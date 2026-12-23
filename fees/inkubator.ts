import { FetchOptions, SimpleAdapter } from "../adapters/types";
import { CHAIN } from "../helpers/chains";
import { fetchInkubator, PLATFORM_FEES_LABEL } from "../helpers/inkubator";
import { METRIC } from "../helpers/metrics";

// Inkubator launchpad fees on Ink.
// Factory 0xcf1E27613DcB4BA2D09c3eACD3789ad90272612b, locker 0x4cDB106097524CFa86D7e60fa2DE8a773A5848b9,
// platform 0x8946a91326Dd2eADE5f5e9F9dF5cA9DdB9C985Ef, pool manager 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32.
// Sources: https://www.inkubator.tech/launch and flockain/inkubator lib/inkubatorDeployment.js.
// Each live pool charges a 1.5% swap fee (15000 hundredths of a bip). The locker splits
// collected fees 52.5% platform / 47.5% creator (PLATFORM_BPS = 5250).

const fetch = async (options: FetchOptions) => {
  return fetchInkubator(options);
};

const methodology = {
  Volume: "Quote-token volume of swaps on Inkubator Uniswap v4 launch pools.",
  Fees: "The 1.5% swap fee paid on Inkubator launch-pool trades, valued in the pool quote token. Total fees are the platform share plus the creator share.",
  Revenue: "Platform fees: 52.5% of the swap fee, the share the Inkubator locker pays to the platform wallet.",
  ProtocolRevenue: "Platform fees retained by the Inkubator platform wallet.",
  SupplySideRevenue: "Creator fees: 47.5% of the swap fee, paid to the coin creator.",
};

const breakdownMethodology = {
  Fees: {
    [METRIC.SWAP_FEES]: "Full 1.5% swap fee on Inkubator Uniswap v4 pools. Equals platform fees plus creator fees.",
  },
  Revenue: {
    [PLATFORM_FEES_LABEL]: "52.5% of the swap fee, paid to the Inkubator platform wallet.",
  },
  ProtocolRevenue: {
    [PLATFORM_FEES_LABEL]: "52.5% of the swap fee, paid to the Inkubator platform wallet.",
  },
  SupplySideRevenue: {
    [METRIC.CREATOR_FEES]: "47.5% of the swap fee, paid to the coin creator.",
  },
};

const adapter: SimpleAdapter = {
  version: 2,
  pullHourly: true,
  fetch,
  chains: [CHAIN.INK],
  // Earliest Inkubator pad using the platform wallet was deployed 2026-12-17.
  start: "2026-12-17",
  methodology,
  breakdownMethodology,
  // Swap fees are also part of the Uniswap v4 Ink pool fees.
  doublecounted: true,
};

export default adapter;
