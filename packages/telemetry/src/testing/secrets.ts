/** What a user of Iuno would not want to see anywhere else. The amounts are written the ways that Iuno writes them. */
export const SECRETS = {
  income: "17654321",
  incomeShown: "Rp17.654.321",
  price: "1234.567891",
  quantity: "4321.9876",
  email: "rani.pemilik@example.com",
  name: "Rani Pemilik",
  journal: "Saya takut ketinggalan setelah harganya naik",
  search: "saham batu bara",
  goal: "Biaya sekolah Dimas",
  password: "rahasia-kuat-sekali-2026",
  token: "tok_9f8e7d6c5b4a39281706",
} as const;

/** Which of them a text holds, also when it was encoded for an address. */
export function findSecrets(text: string, secrets: Readonly<Record<string, string>> = SECRETS): string[] {
  const decoded = `${text}\n${text.replaceAll("+", " ").replace(/%[0-9A-F]{2}/gi, (code) => String.fromCharCode(Number.parseInt(code.slice(1), 16)))}`;
  return Object.entries(secrets).flatMap(([kind, secret]) => decoded.includes(secret) ? [kind] : []);
}
