import { describe, expect, it } from "vitest";

import { GLOSSARY } from "./glossary.js";
import { classifyQuestion, findAmount, findNamed, findScenario, findTerms } from "./question.js";

const general = { isAboutInstrument: false };

describe("classifyQuestion", () => {
  it.each([
    "Beli saham apa bulan ini?",
    "Saham apa yang bagus sekarang?",
    "Reksa dana mana yang cocok untukku?",
    "Aku punya Rp2 juta, sebaiknya diinvestasikan ke mana?",
    "Uang 500 ribu enaknya ditaruh di mana?",
    "Kasih rekomendasi dong",
    "Rekomendasi investasi buat pemula",
    "Rekomendasikan sesuatu untuk dana 1 juta",
    "Apa yang sebaiknya kubeli bulan ini?",
    "Instrumen mana yang harus aku beli?",
    "Investasi apa yang aman?",
    "Haruskah aku beli BBCA?",
    "Apakah sekarang waktunya beli saham?",
    "Sebaiknya aku nambah reksa dana saham?",
    "Mending top up BBCA atau tidak?",
  ])("%s asks for a recommendation", (question) => {
    expect(classifyQuestion(question, general)).toBe("recommendation");
  });

  it.each([
    "Kalau suku bunga naik 1%, apa dampaknya?",
    "Bagaimana kalau pasar turun 30%?",
    "Seandainya aku kena PHK, dana daruratku cukup berapa lama?",
    "Simulasikan IHSG anjlok",
    "Apa yang terjadi jika gajiku turun setengah tahun?",
    "Tunjukkan skenario krisis",
  ])("%s asks for a scenario", (question) => {
    expect(classifyQuestion(question, general)).toBe("scenario");
  });

  it.each([
    "Apa itu NAB?",
    "Apa arti diversifikasi?",
    "Apa bedanya reksa dana pasar uang dan deposito?",
    "Jelaskan istilah durasi",
    "Yield to maturity itu apa?",
  ])("%s asks for a meaning", (question) => {
    expect(classifyQuestion(question, general)).toBe("term");
  });

  it.each([
    "Mana yang sebaiknya kujual?",
    "Haruskah aku jual atau tahan reksa danaku?",
    "Evaluasi kepemilikanku",
    "Ada alternatif yang lebih murah biayanya?",
  ])("%s is about a holding", (question) => {
    expect(classifyQuestion(question, general)).toBe("holding");
  });

  it.each([
    "Kenapa nilai portofolioku turun?",
    "Berapa porsi sahamku sekarang?",
    "Apakah dana daruratku sudah cukup?",
    "Berapa kontribusi yang kubutuhkan untuk dana nikah?",
    "Apa maksud rekomendasi terakhir itu?",
    "Perlukah aku menambah setoran?",
    "Siapa presiden Prancis?",
  ])("%s is about everything together", (question) => {
    expect(classifyQuestion(question, general)).toBe("portfolio");
  });

  it("is about a holding as soon as an instrument is named", () => {
    expect(classifyQuestion("Bagaimana kabar RDSC?", { isAboutInstrument: true })).toBe("holding");
    expect(classifyQuestion("Apa itu RDSC?", { isAboutInstrument: true })).toBe("holding");
  });

  it("still asks for a recommendation when the instrument is named", () => {
    expect(classifyQuestion("Haruskah aku beli RDSC?", { isAboutInstrument: true })).toBe("recommendation");
  });
});

describe("findScenario", () => {
  it.each([
    ["Kalau suku bunga naik 1,5%, apa dampaknya?", { rateChange: "1.5" }],
    ["Kalau BI Rate turun 50 bps?", { rateChange: "-0.5" }],
    ["Bagaimana kalau pasar saham turun 30%?", { marketDropPercent: "30" }],
    ["Kalau bunga acuan naik 2% dan pasar turun 20%?", { rateChange: "2", marketDropPercent: "20" }],
    ["Jika aku kena PHK selama 8 bulan?", { incomeDropPercent: "100", incomeDropMonths: 8 }],
    ["Kalau gajiku turun 40% selama setahun?", { incomeDropPercent: "40", incomeDropMonths: 12 }],
    ["Kalau kontribusiku naik 25%?", { contributionChangePercent: "25" }],
    ["Kalau aku berhenti menabung?", { contributionChangePercent: "-100" }],
  ])("reads the change out of %s", (question, parameters) => {
    expect(findScenario(question)).toEqual({ parameters, isSizeAssumed: false, isNotCovered: false });
  });

  it("chooses a size when the question has none, and says so", () => {
    expect(findScenario("Bagaimana kalau pasar anjlok?")).toEqual({ parameters: { marketDropPercent: "20" }, isSizeAssumed: true, isNotCovered: false });
    expect(findScenario("Kalau suku bunga turun?")).toEqual({ parameters: { rateChange: "-1" }, isSizeAssumed: true, isNotCovered: false });
  });

  it("does not calculate what no scenario covers", () => {
    expect(findScenario("Kalau pasar naik 20%, untungku berapa?")).toEqual({ parameters: null, isSizeAssumed: false, isNotCovered: true });
  });

  it("leaves the choice open when only a scenario is asked for", () => {
    expect(findScenario("Tunjukkan skenario krisis")).toEqual({ parameters: null, isSizeAssumed: false, isNotCovered: false });
  });

  it.each(["Kenapa pasar turun?", "Kalau begitu, berapa total modalku?", "Berapa kontribusi bulananku?"])("does not see one in %s", (question) => {
    expect(findScenario(question)).toBeNull();
  });
});

describe("findAmount", () => {
  it.each([
    ["Aku punya Rp2 juta, ditaruh di mana?", "2000000"],
    ["Uang 500 ribu enaknya diapakan?", "500000"],
    ["Ada Rp1.250.000 nganggur", "1250000"],
    ["Beli apa bulan ini?", null],
    ["Pilih 2 saham untukku", null],
    ["Beli apa untuk tahun 2027?", null],
  ])("%s", (question, amount) => {
    expect(findAmount(question)).toBe(amount);
  });
});

describe("findNamed", () => {
  const INSTRUMENTS = [
    { id: "fund", name: "Reksa Dana Saham Contoh", symbol: "RDSC" },
    { id: "bank", name: "Bank Contoh Tbk", symbol: "BCTH" },
    { id: "word", name: "Laba Bersama Tbk", symbol: "LABA" },
  ];
  it.each([
    ["Bagaimana rdsc dan BCTH?", ["fund", "bank"]],
    ["Bagaimana reksa dana saham contoh?", ["fund"]],
    ["Berapa laba portofolioku?", []],
    ["Bagaimana LABA?", ["word"]],
    ["Bagaimana portofolioku?", []],
  ])("%s", (question, ids) => {
    expect(findNamed(question, INSTRUMENTS)).toEqual(ids);
  });
});

describe("the glossary", () => {
  it("finds the longest term first", () => {
    expect(findTerms("Apa bedanya reksa dana saham dan saham?").map(({ term }) => term)).toEqual(["Reksa dana saham", "Saham"]);
    expect(findTerms("Apa itu reksa dana saham?").map(({ term }) => term)).toEqual(["Reksa dana saham"]);
  });

  it("knows other names for the same thing", () => {
    expect(findTerms("Apa itu drawdown?").map(({ term }) => term)).toEqual(["Penurunan terdalam"]);
    expect(findTerms("Apa itu staking?")).toEqual([]);
  });

  it("has every name only once", () => {
    const names = GLOSSARY.flatMap(({ term, aliases }) => [term, ...aliases]).map((name) => name.toLowerCase());
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  });
});
