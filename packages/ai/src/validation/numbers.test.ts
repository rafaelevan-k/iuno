import { parseDecimal } from "@iuno/domain/decimal";
import { describe, expect, it } from "vitest";

import { findNumbers, type AmountKind } from "./numbers.js";

const scaled = (value: string) => parseDecimal(value, 8);
/** "kind value step", or the parts of a date. */
const read = (text: string) => findNumbers(text).map((number) => {
  if (number.kind === "date") return [number.year, number.month, number.day].filter((part) => part !== undefined).join("-");
  return number.kind === "unreadable" ? number.kind : { kind: number.kind, size: number.size, isNegative: number.isNegative, step: number.step };
});
const amount = (kind: AmountKind, value: string, step = "1", isNegative = false) => ({ kind, size: scaled(value), isNegative, step: scaled(step) });

describe("findNumbers", () => {
  it.each([
    ["Rp200.000", "idr", "200000", "1"],
    ["Rp 1.523,4567", "idr", "1523.4567", "0.0001"],
    ["Rp. 6.600.000", "idr", "6600000", "1"],
    ["IDR 200.000", "idr", "200000", "1"],
    ["200.000 rupiah", "idr", "200000", "1"],
    ["Rp200 ribu", "idr", "200000", "1000"],
    ["Rp1,5 juta", "idr", "1500000", "100000"],
    ["Rp2 miliar", "idr", "2000000000", "1000000000"],
    ["lima juta rupiah", "idr", "5000000", "1"],
    ["41,27%", "percent", "41.27", "0.01"],
    ["41.27%", "percent", "41.27", "0.01"],
    ["20 persen", "percent", "20", "1"],
    ["dua puluh lima persen", "percent", "25", "1"],
    ["6,25% per tahun", "percent_per_year", "6.25", "0.01"],
    ["6 persen/tahun", "percent_per_year", "6", "1"],
    ["1,5 poin persen", "percentage_points", "1.5", "0.1"],
    ["131,2804 unit", "units", "131.2804", "0.0001"],
    ["1.500 lembar", "units", "1500", "1"],
    ["5 lot", "lots", "5", "1"],
    ["7 bulan", "months", "7", "1"],
    ["dua belas bulan", "months", "12", "1"],
    ["3 tahun", "years", "3", "1"],
    ["3 tahunnya", "years", "3", "1"],
    ["12,3 kali", "times", "12.3", "0.1"],
    ["dua kali", "times", "2", "1"],
    ["skor 72,5 dari 100", "score", "72.5", "0.1"],
    ["skor 72,5", "score", "72.5", "0.1"],
    ["tingkat 5 dari 7", "level", "5", "1"],
    ["tingkat risikonya adalah 5", "level", "5", "1"],
    ["4 hal", "count", "4", "1"],
    ["3 desa", "count", "3", "1"],
    ["30 hari", "other", "30", "1"],
    ["seratus dua puluh ribu", "count", "120000", "1"],
  ] as const)("reads %s", (text, kind, value, step) => {
    expect(read(text)).toEqual([amount(kind, value, step)]);
    expect(read(`Nilainya ${text}, jadi cukup.`)).toEqual([amount(kind, value, step)]);
  });

  it.each([
    ["-18,43%", "percent", "18.43", "0.01"],
    ["minus 18,43%", "percent", "18.43", "0.01"],
    ["-Rp1.500", "idr", "1500", "1"],
    ["Rp-1.500", "idr", "1500", "1"],
  ] as const)("sees that %s is below zero", (text, kind, value, step) => {
    expect(read(text)).toEqual([amount(kind, value, step, true)]);
  });

  it.each([
    ["1 Januari 2032", "2032-01-01"],
    ["24 Des 2026", "2026-12-24"],
    ["pada 9 Agustus", "08-09"],
    ["Januari 2032", "2032-01"],
    ["2026-12-24", "2026-12-24"],
    ["24/12/2026", "2026-12-24"],
    ["sampai 2032", "2032"],
  ])("reads the date %s", (text, date) => {
    expect(read(text)).toEqual([date]);
  });

  it("reads several in one sentence, in order", () => {
    expect(read("Dalam 3 tahun terakhir turun 18,43% dari Rp1.523,4567 pada 23 Desember 2026.")).toEqual([
      amount("years", "3"), amount("percent", "18.43", "0.01"), amount("idr", "1523.4567", "0.0001"), "2026-12-23",
    ]);
  });

  it("does not take the second half of a range for a negative number", () => {
    expect(read("2-3 tahun")).toEqual([amount("count", "2")]);
    expect(read("antara 2 dan 3 tahun")).toEqual([amount("count", "2"), amount("years", "3")]);
  });

  it("counts a year only when something happened in it", () => {
    expect(read("Dalam setahun terakhir")).toEqual([amount("years", "1")]);
    expect(read("rugi 20% setahun")).toEqual([amount("percent", "20")]);
    expect(read("setiap tahun")).toEqual([]);
  });

  it.each(["separuh portofoliomu", "sepertiga dananya", "1.2.3", "Rp1.23.456"])("cannot read %s", (text) => {
    expect(read(text)).toEqual(["unreadable"]);
  });

  it.each([
    "Saham satu perusahaan bisa kehilangan sebagian besar nilainya.",
    "Ada dua hal yang perlu kamu tinjau.",
    "Butuh waktu bertahun-tahun untuk pulih.",
    "Obligasi FR0098 dan SR021T3.",
    "Junior, maret, dan limakan bukan angka.",
    "Marilah mulai.",
    "Seribuan orang sudah mencobanya.",
  ])("finds no number in: %s", (text) => {
    expect(read(text)).toEqual([]);
  });

  it("says where it stands", () => {
    const text = "Skor 72,5 dari 100, lalu Rp200 ribu lagi.";
    expect(findNumbers(text).map(({ start, end, text: written }) => [text.slice(start, end).trim(), written])).toEqual([["72,5 dari 100", "72,5 dari 100"], ["Rp200 ribu", "Rp200 ribu"]]);
  });
});
