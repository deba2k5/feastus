// Arc testnet USDC payments.
// The payer sends an exact USDC amount to ARC_TREASURY_ADDRESS. We find it on-chain two ways:
//  - the browser hands us the tx hash right after the wallet sends it (fast path), and
//  - a watcher scans USDC Transfer logs to the treasury every couple of seconds (works from any wallet).
// Each pending payment gets a unique amount (last 3 decimal places are a tag) so a log maps to one payment.
// We never hold a private key: this side only reads the chain.
import { createPublicClient, http, getAddress, isAddress, parseEventLogs, erc20Abi, formatUnits, toHex } from 'viem';
import { arcTestnet, arc as arcMainnet } from 'viem/chains';

const USDC = getAddress('0x3600000000000000000000000000000000000000'); // USDC ERC-20 interface on Arc (6 decimals)
const DECIMALS = 6;
const TRANSFER = erc20Abi.find(x => x.type === 'event' && x.name === 'Transfer');

export function arcProvider(env, log = console) {
  const mainnet = env.ARC_NETWORK === 'mainnet';
  const chain = mainnet ? arcMainnet : arcTestnet;
  const why = mainnet && env.ARC_ALLOW_MAINNET !== '1' ? 'ARC_NETWORK=mainnet needs ARC_ALLOW_MAINNET=1 (real money).'
    : !isAddress(env.ARC_TREASURY_ADDRESS || '') ? 'Set ARC_TREASURY_ADDRESS in .env to the wallet address that receives payments.' : null;
  const treasury = why ? null : getAddress(env.ARC_TREASURY_ADDRESS);
  const rpc = env.ARC_RPC_URL || chain.rpcUrls.default.http[0];
  const client = createPublicClient({ chain, transport: http(rpc, { retryCount: 3, timeout: 15_000 }), pollingInterval: 1000 });
  const explorer = chain.blockExplorers?.default?.url;
  const rate = Number(env.ARC_INR_PER_USDC || 88);       // ₹ per 1 USDC
  const scale = Number(env.ARC_AMOUNT_SCALE || 0.01);    // testnet: charge 1% so a faucet top-up covers it
  const info = {
    name: 'arc', label: `Arc ${mainnet ? 'mainnet' : 'testnet'} · USDC`, blurb: 'Pay test USDC from a browser wallet; confirmed on-chain.', enabled: !why, reason: why, testnet: !mainnet,
    network: mainnet ? 'arc-mainnet' : 'arc-testnet', chainId: chain.id, chainHex: toHex(chain.id), chainName: chain.name, rpcUrl: rpc,
    explorerUrl: explorer, token: { symbol: 'USDC', address: USDC, decimals: DECIMALS }, payTo: treasury,
    faucetUrl: mainnet ? null : 'https://faucet.circle.com/', rate, scale,
  };

  // Base amount in 6-dp units, rounded down to 0.001 USDC, then a 1..999 tag that is unique among pending payments.
  function quote(amountInr, takenTags) {
    const base = BigInt(Math.max(10_000, Math.floor((amountInr / rate) * scale * 1e6))); // at least 0.01 USDC
    const floor = (base / 1000n) * 1000n;
    for (let i = 0; i < 50; i++) {
      const tag = BigInt(1 + Math.floor(Math.random() * 999));
      if (!takenTags.has(floor + tag)) return floor + tag;
    }
    throw new Error('Too many payments are waiting. Cancel one and try again.');
  }

  async function prepare(amountInr, takenUnits) {
    if (why) throw Object.assign(new Error(why), { status: 400 });
    const units = quote(amountInr, takenUnits);
    const fromBlock = await client.getBlockNumber();
    return { currency: 'USDC', amountUnits: units, network: info.network, chainId: chain.id, payTo: treasury, fromBlock };
  }

  // Scan new blocks for USDC sent to the treasury; returns [{txHash, from, value, block}]
  let scanned = null;
  async function scan(fromBlock) {
    const head = await client.getBlockNumber();
    let start = scanned == null ? BigInt(fromBlock) : (scanned + 1n > BigInt(fromBlock) ? scanned + 1n : BigInt(fromBlock));
    const found = [];
    while (start <= head) {
      const end = start + 1999n < head ? start + 1999n : head;
      const logs = await client.getLogs({ address: USDC, event: TRANSFER, args: { to: treasury }, fromBlock: start, toBlock: end });
      for (const l of logs) found.push({ txHash: l.transactionHash, from: getAddress(l.args.from), value: l.args.value, block: l.blockNumber });
      start = end + 1n;
    }
    scanned = head;
    return found;
  }
  const rewind = () => { scanned = null; };

  // Fast path: check one transaction the browser reported.
  async function verifyTx(hash, amountUnits) {
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) throw Object.assign(new Error('That is not a transaction hash.'), { status: 400 });
    let receipt;
    try { receipt = await client.waitForTransactionReceipt({ hash, timeout: 20_000, pollingInterval: 700 }); }
    catch { return { state: 'waiting' }; }
    if (receipt.status !== 'success') return { state: 'failed', reason: 'The transaction reverted on-chain.' };
    const hit = parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs })
      .find(l => getAddress(l.address) === USDC && getAddress(l.args.to) === treasury && l.args.value === BigInt(amountUnits));
    if (!hit) return { state: 'failed', reason: `No transfer of exactly ${formatUnits(BigInt(amountUnits), DECIMALS)} USDC to the payment address in that transaction.` };
    return { state: 'paid', txHash: hash, from: getAddress(hit.args.from), block: receipt.blockNumber };
  }

  const txUrl = h => (explorer && h ? `${explorer}/tx/${h}` : null);
  const format = u => formatUnits(BigInt(u), DECIMALS);
  return { info, prepare, scan, rewind, head: () => scanned, verifyTx, txUrl, format, client };
}
