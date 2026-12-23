import { AbiCoder, ethers } from "ethers";
import { FetchOptions } from "../adapters/types";
import { METRIC } from "./metrics";

// Inkubator (https://www.inkubator.tech) coin launchpad on Ink, chain id 57073.
// Addresses: flockain/inkubator lib/inkubatorDeployment.js and lib/inkPadAddresses.js.
// Current launch factory, hook, locker, and platform wallet:
export const INKUBATOR_FACTORY = "0xcf1E27613DcB4BA2D09c3eACD3789ad90272612b";
export const INKUBATOR_HOOK = "0x58a0dC74802Df6dC5393dd8A286c283CDe560a00";
export const INKUBATOR_LOCKER = "0x4cDB106097524CFa86D7e60fa2DE8a773A5848b9";
export const INKUBATOR_PLATFORM = "0x8946a91326Dd2eADE5f5e9F9dF5cA9DdB9C985Ef";
// Uniswap v4 PoolManager on Ink. Same address as dexs/uniswap-v4.ts.
export const INKUBATOR_POOL_MANAGER = "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32";

// Earlier Inkubator pads that still use the same platform wallet.
// The current site looks these up for coins launched before the live factory.
// 0x30CdDf822aa5c35f3bd07C10D443840F18c351d5 is omitted: its platform() is the
// Squeeze wallet 0x6C61feE73584670AbEd65101946734006DAB12d6, not Inkubator.
export const INKUBATOR_FACTORIES = [
  INKUBATOR_FACTORY,
  "0x62605972F8d121cBA8b8842c054B034966f57DAF",
  "0xa975Da007Bf0E9Cd9D3fad40b2604497CB955424",
  "0xFcCD444dA27f5cfa3Fe579deAcf831f32300d701",
  "0x9aA0F25Eea806919dAdA24771411898797fdba03",
];

// Locker PLATFORM_BPS. Launch page states the collect split as 52.5% / 47.5%.
// Source: inkPadTrade.js PLATFORM_FEE_BPS and on-chain locker.PLATFORM_BPS().
export const PLATFORM_FEE_BPS = 5250n;
const BPS_DENOM = 10000n;
const FEE_DENOM = 1000000n;

// Ink public RPC rejects eth_getLogs ranges greater than 1000 blocks.
const LOG_BLOCK_RANGE = 999;

const SWAP_EVENT =
  "event Swap(bytes32 indexed id, address indexed sender, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)";

const FACTORY_PLATFORM_ABI = "address:platform";
const FACTORY_LOCKER_ABI = "address:locker";
const FACTORY_LENGTH_ABI = "uint256:allTokensLength";
const FACTORY_TOKEN_ABI = "function allTokens(uint256) view returns (address)";
const FACTORY_QUOTE_ABI =
  "function launches(address) view returns (address token, address creator, string metadataUri, uint24 fee, int24 tickSpacing, bool exists, address quote)";
const FACTORY_POOL_ABI =
  "function poolKeyOf(address) view returns (address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks)";
const LOCKER_BPS_ABI = "uint256:PLATFORM_BPS";
const LOCKER_PLATFORM_ABI = "address:platform";

export const PLATFORM_FEES_LABEL = "Platform Fees";

type Pool = {
  poolId: string;
  currency0: string;
  currency1: string;
  quote: string;
};

function poolIdOf(currency0: string, currency1: string, fee: number, tickSpacing: number, hooks: string): string {
  return ethers
    .keccak256(
      AbiCoder.defaultAbiCoder().encode(
        ["address", "address", "uint24", "int24", "address"],
        [currency0, currency1, fee, tickSpacing, hooks],
      ),
    )
    .toLowerCase();
}

function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

async function loadPools(options: FetchOptions): Promise<{ pools: Map<string, Pool>; platformBps: bigint }> {
  const platforms: string[] = await options.api.multiCall({
    abi: FACTORY_PLATFORM_ABI,
    calls: INKUBATOR_FACTORIES.map((target) => ({ target })),
  });
  const lockers: string[] = await options.api.multiCall({
    abi: FACTORY_LOCKER_ABI,
    calls: INKUBATOR_FACTORIES.map((target) => ({ target })),
  });
  const lengths: Array<string | number | bigint> = await options.api.multiCall({
    abi: FACTORY_LENGTH_ABI,
    calls: INKUBATOR_FACTORIES.map((target) => ({ target })),
  });

  for (let i = 0; i < INKUBATOR_FACTORIES.length; i++) {
    if (!sameAddress(platforms[i], INKUBATOR_PLATFORM)) {
      throw new Error(`inkubator: factory ${INKUBATOR_FACTORIES[i]} platform is ${platforms[i]}`);
    }
  }

  const lockerPlatforms: string[] = await options.api.multiCall({
    abi: LOCKER_PLATFORM_ABI,
    calls: lockers.map((target) => ({ target })),
  });
  const lockerBps: Array<string | number | bigint> = await options.api.multiCall({
    abi: LOCKER_BPS_ABI,
    calls: lockers.map((target) => ({ target })),
  });

  let platformBps: bigint | undefined;
  for (let i = 0; i < lockers.length; i++) {
    if (!sameAddress(lockerPlatforms[i], INKUBATOR_PLATFORM)) {
      throw new Error(`inkubator: locker ${lockers[i]} platform is ${lockerPlatforms[i]}`);
    }
    const bps = BigInt(lockerBps[i]);
    if (platformBps === undefined) platformBps = bps;
    else if (platformBps !== bps) {
      throw new Error(`inkubator: locker fee split differs (${platformBps} vs ${bps})`);
    }
  }
  if (platformBps === undefined) throw new Error("inkubator: no locker fee split");
  if (platformBps !== PLATFORM_FEE_BPS) {
    throw new Error(`inkubator: locker PLATFORM_BPS is ${platformBps}, expected ${PLATFORM_FEE_BPS}`);
  }

  const pools = new Map<string, Pool>();
  for (let i = 0; i < INKUBATOR_FACTORIES.length; i++) {
    const factory = INKUBATOR_FACTORIES[i];
    const length = Number(lengths[i]);
    if (!Number.isFinite(length) || length <= 0) continue;

    const tokens: string[] = await options.api.multiCall({
      abi: FACTORY_TOKEN_ABI,
      calls: Array.from({ length }, (_, index) => ({ target: factory, params: [index] })),
    });
    const launches = await options.api.multiCall({
      abi: FACTORY_QUOTE_ABI,
      calls: tokens.map((token) => ({ target: factory, params: [token] })),
    });
    const keys = await options.api.multiCall({
      abi: FACTORY_POOL_ABI,
      calls: tokens.map((token) => ({ target: factory, params: [token] })),
    });

    for (let t = 0; t < tokens.length; t++) {
      const launch = launches[t];
      const key = keys[t];
      if (!launch?.exists && launch?.[5] !== true) {
        throw new Error(`inkubator: ${tokens[t]} is listed on ${factory} but launches().exists is false`);
      }
      const quote = String(launch.quote ?? launch[6]);
      const currency0 = String(key.currency0 ?? key[0]);
      const currency1 = String(key.currency1 ?? key[1]);
      const fee = Number(key.fee ?? key[2]);
      const tickSpacing = Number(key.tickSpacing ?? key[3]);
      const hooks = String(key.hooks ?? key[4]);
      const poolId = poolIdOf(currency0, currency1, fee, tickSpacing, hooks);
      pools.set(poolId, { poolId, currency0, currency1, quote });
    }
  }

  return { pools, platformBps };
}

async function swapLogs(options: FetchOptions) {
  const fromBlock = await options.getFromBlock();
  const toBlock = await options.getToBlock();
  const logs: any[] = [];
  for (let start = fromBlock; start <= toBlock; start += LOG_BLOCK_RANGE + 1) {
    const end = Math.min(toBlock, start + LOG_BLOCK_RANGE);
    const chunk = await options.getLogs({
      target: INKUBATOR_POOL_MANAGER,
      eventAbi: SWAP_EVENT,
      fromBlock: start,
      toBlock: end,
    });
    logs.push(...chunk);
  }
  return logs;
}

function abs(value: bigint): bigint {
  return value < 0n ? -value : value;
}

/**
 * Quote-side volume and the swap fee, both denominated in the pool quote.
 * Uniswap v4 charges the fee on the input token. A buy pays the quote, so the
 * fee is quoteIn * fee / 1e6. A sell pays the launch token and the quote amount
 * is the output, so the quote value of that fee is quoteOut * fee / (1e6 - fee).
 */
function quoteVolumeAndFee(log: any, pool: Pool): { volume: bigint; fee: bigint } {
  const amount0 = BigInt(log.amount0);
  const amount1 = BigInt(log.amount1);
  const quoteIs0 = sameAddress(pool.currency0, pool.quote);
  const quoteDelta = quoteIs0 ? amount0 : amount1;
  const volume = abs(quoteDelta);
  const feePpm = BigInt(log.fee);
  if (feePpm <= 0n || feePpm >= FEE_DENOM) {
    throw new Error(`inkubator: swap fee ${feePpm} is outside (0, 1e6)`);
  }
  const fee = quoteDelta < 0n ? (volume * feePpm) / FEE_DENOM : (volume * feePpm) / (FEE_DENOM - feePpm);
  return { volume, fee };
}

export async function fetchInkubator(options: FetchOptions) {
  const { pools, platformBps } = await loadPools(options);
  const dailyVolume = options.createBalances();
  const dailyFees = options.createBalances();
  const dailyRevenue = options.createBalances();
  const dailySupplySideRevenue = options.createBalances();

  const logs = await swapLogs(options);
  for (const log of logs) {
    const pool = pools.get(String(log.id).toLowerCase());
    if (!pool) continue;
    const { volume, fee } = quoteVolumeAndFee(log, pool);
    if (volume > 0n) dailyVolume.add(pool.quote, volume.toString());
    if (fee <= 0n) continue;

    const platformFee = (fee * platformBps) / BPS_DENOM;
    const creatorFee = fee - platformFee;
    dailyFees.add(pool.quote, fee.toString(), METRIC.SWAP_FEES);
    if (platformFee > 0n) dailyRevenue.add(pool.quote, platformFee.toString(), PLATFORM_FEES_LABEL);
    if (creatorFee > 0n) dailySupplySideRevenue.add(pool.quote, creatorFee.toString(), METRIC.CREATOR_FEES);
  }

  return {
    dailyVolume,
    dailyFees,
    dailyRevenue,
    dailyProtocolRevenue: dailyRevenue,
    dailySupplySideRevenue,
  };
}
