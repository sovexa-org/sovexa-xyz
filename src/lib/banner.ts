/** A hand-lettered shell banner. Each column is a printable ASCII character. */
export const BANNER = [
  "   _____  ____  _    _______  __  __    ___",
  "  / ___/ / __ \\| |  / / ____/ \\ \\/ /   /   |",
  "  \\__ \\ / / / /| | / / __/     >  /   / /| |",
  " ___/ // /_/ / | |/ / /___    /  <   / ___ |",
  "/____/ \\____/  |___/_____/   /_/\\_\\ /_/  |_|",
] as const;

export const BANNER_WIDTH = Math.max(...BANNER.map(line => line.length));

export const PROMPT = "sovexa@lab:~$ ";
