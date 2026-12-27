/** In this order: most browsers also name the ones they are like. */
const BROWSERS: [RegExp, string][] = [[/Edg(A|iOS)?\//, "Edge"], [/OPR\//, "Opera"], [/SamsungBrowser\//, "Samsung Internet"], [/Firefox\/|FxiOS\//, "Firefox"], [/Chrome\/|CriOS\//, "Chrome"], [/Safari\//, "Safari"]];
const SYSTEMS: [RegExp, string][] = [[/iPhone/, "iPhone"], [/iPad/, "iPad"], [/Android/, "Android"], [/Windows/, "Windows"], [/CrOS/, "Chromebook"], [/Mac OS X/, "Mac"], [/Linux/, "Linux"]];
const nameIn = (names: [RegExp, string][], text: string) => names.find(([pattern]) => pattern.test(text))?.[1];

/** "Chrome di Windows". Only a hint: a browser can say that it is another one. */
export function describeDevice(userAgent: string | null): string {
  const [browser, system] = [nameIn(BROWSERS, userAgent ?? ""), nameIn(SYSTEMS, userAgent ?? "")];
  return browser && system ? `${browser} di ${system}` : browser ?? system ?? "Perangkat tidak dikenal";
}
