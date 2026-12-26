/**
 * Temporary Christmas theme: cap on the logo, fairy lights, and Santa's sleigh over a snowy
 * village while IRIS loads. It switches itself off at FESTIVE_UNTIL (page loads after that are
 * normal). The accent colour still changes on every load.
 *
 * The script in app/layout.tsx sets data-festive on <html> before first paint; everything in
 * app/festive.css hangs off that attribute. To remove the theme for good, delete this file,
 * festive.css, components/iris/festive-scene.tsx, public/festive and the cap in iris-logo.tsx.
 *
 * Images are our own 3D renders. The reindeer model and its gallop are by Quaternius (CC0).
 */
export const FESTIVE_UNTIL = "2027-01-02T00:00:00+05:30";

export const isFestive = () => typeof document !== "undefined" && document.documentElement.dataset.festive === "christmas";
