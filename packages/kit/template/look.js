// Puts this site's colours on the page. They come from neighbour.json.
const COLOR = /^#[0-9a-f]{6}$/i;

export function dress(profile) {
  for (const [name, value] of Object.entries(profile.theme || {})) {
    if (COLOR.test(value)) document.documentElement.style.setProperty(`--${name}`, value);
  }
  if (document.querySelector("link[data-site-styles]")) return;
  const sheet = document.createElement("link");
  sheet.rel = "stylesheet";
  sheet.dataset.siteStyles = "";
  sheet.href = new URL("./styles.css", import.meta.url).href;
  document.head.append(sheet);
}
