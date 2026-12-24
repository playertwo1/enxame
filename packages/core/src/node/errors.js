/** @param {string} code */
export function error(code) {
  return Object.assign(new Error(code), { code });
}
