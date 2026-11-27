// Amounts on Stellar are shown as decimal text with seven places ("12.3456789")
// and held as whole stroops. These two functions convert exactly, with no floats.

export function stroopsText(amount) {
  if (typeof amount !== "bigint" || amount < 0n) throw new Error("an amount is a non-negative bigint");
  const whole = amount / 10_000_000n;
  const fraction = (amount % 10_000_000n).toString().padStart(7, "0");
  return `${whole}.${fraction}`;
}

export function stroopsOf(text) {
  const match = /^(0|[1-9][0-9]{0,11})\.([0-9]{7})$/.exec(String(text));
  if (!match) throw new Error("unexpected amount form");
  return BigInt(match[1]) * 10_000_000n + BigInt(match[2]);
}
