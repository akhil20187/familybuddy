// A tiny stand-in so these design files open in any browser.
// The design tool wraps each screen in <x-dc> and puts fonts and styles in <helmet>;
// this moves those into the page head and shows the screen. Interactive bits don't run.
document.addEventListener("DOMContentLoaded", () => {
  for (const helmet of document.querySelectorAll("x-dc helmet")) {
    for (const child of [...helmet.children]) document.head.appendChild(child);
    helmet.remove();
  }
  for (const dc of document.querySelectorAll("x-dc")) dc.style.display = "contents";
});
