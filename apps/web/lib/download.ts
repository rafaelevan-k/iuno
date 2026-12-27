/** Lets the browser save what is at this address. The page stays, also when the server refuses. */
export const download = (address: string, name = "") => Object.assign(document.createElement("a"), { href: address, download: name }).click();
