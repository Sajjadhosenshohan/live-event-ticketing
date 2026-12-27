// Every time rule reads the server time from here. Tests set it to reproduce Section 9.
let fixed: Date | null = null;

export const clock = {
  now: () => (fixed ? new Date(fixed) : new Date()),
  set: (at: Date | string | null) => {
    fixed = at ? new Date(at) : null;
  },
};
