import { FetchOptions, SimpleAdapter } from "../adapters/types";
import { CHAIN } from "../helpers/chains";
import { fetchInkubator } from "../helpers/inkubator";

// Inkubator launchpad volume on Ink.
// Factory 0xcf1E27613DcB4BA2D09c3eACD3789ad90272612b, Uniswap v4 PoolManager 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32.
// Sources: https://www.inkubator.tech and flockain/inkubator lib/inkubatorDeployment.js.

const fetch = async (options: FetchOptions) => {
  const { dailyVolume } = await fetchInkubator(options);
  return { dailyVolume };
};

const adapter: SimpleAdapter = {
  version: 2,
  pullHourly: true,
  fetch,
  chains: [CHAIN.INK],
  // Earliest Inkubator pad using the platform wallet was deployed 2026-12-17.
  start: "2026-12-17",
  methodology: {
    Volume: "Quote-token volume of swaps on Inkubator Uniswap v4 launch pools.",
  },
};

export default adapter;
