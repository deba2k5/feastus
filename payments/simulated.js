// Simulated gateway: behaves like a real one in real time (authorise -> broadcast -> 3 confirmations -> paid),
// streamed to the organiser over Server-Sent Events. No money moves and no card details are taken.
export function simulatedProvider() {
  const info = { name: 'simulated', label: 'Simulated gateway', blurb: 'A live test payment with confirmations. No money moves.', enabled: true, reason: null, testnet: true, network: 'simulated' };
  async function prepare(amountInr) {
    return { currency: 'INR', amountUnits: BigInt(Math.round(amountInr * 100)), network: 'simulated', chainId: null, payTo: 'mealproof-simulated' };
  }
  return { info, prepare };
}
