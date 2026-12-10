/**
 * What: Where the light or dark choice is kept, and how a page applies it.
 * Why: The script in the page head and the button must use the same names.
 */
export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "office-theme";

/** Runs before the first paint, so a saved choice never flashes the other theme. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;
