// Vercel starts the API from here. It looks for a file that imports Express, first in
// this folder and then in `src`, where it would find `app.ts`, which starts nothing.
import "express";
import process from "node:process";

// Whether Vercel sets it for a function is not written down. Packages read it while they
// load, so it has to be there before them.
process.env.NODE_ENV ??= "production";

export default (await import("./dist/vercel.js")).default;
