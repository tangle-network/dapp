import { PresetTypedChainId } from '@tangle-network/dapp-types';
import {
  chainsConfig,
  wagmiChains,
} from '@tangle-network/dapp-config/chains/evm';
import { mainnet } from 'viem/chains';

// viem's default mainnet RPC answers a browser's CORS preflight with no
// Access-Control-Allow-Origin, so every read through it fails in the browser
// (app.tangle.tools console, public-app-render alarm 2026-12-16).
const CORS_REFUSING_DEFAULT = mainnet.rpcUrls.default.http[0];

describe('Ethereum mainnet RPC', () => {
  it('is not viem default in the wagmi transports', () => {
    const chain = wagmiChains.find(({ id }) => id === mainnet.id);
    expect(chain?.rpcUrls.default.http[0]).toBeDefined();
    expect(chain?.rpcUrls.default.http[0]).not.toBe(CORS_REFUSING_DEFAULT);
  });

  it('is not viem default in the chain config', () => {
    const chain = chainsConfig[PresetTypedChainId.EthereumMainNet];
    expect(chain.rpcUrls.default.http[0]).not.toBe(CORS_REFUSING_DEFAULT);
  });
});
