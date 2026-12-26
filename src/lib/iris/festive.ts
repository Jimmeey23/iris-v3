/**
 * Temporary Christmas theme: palette, cap on the logo, fairy lights, snowy loading screen and
 * Santa's flight. It switches itself off at FESTIVE_UNTIL (page loads after that are normal).
 *
 * The script in app/layout.tsx sets data-festive on <html> before first paint; everything in
 * app/festive.css hangs off that attribute. To remove the theme for good, delete this file,
 * festive.css, components/iris/santa-flight.tsx and LogoCap in iris-logo.tsx.
 */
export const FESTIVE_UNTIL = "2027-01-02T00:00:00+05:30";

export const isFestive = () => typeof document !== "undefined" && document.documentElement.dataset.festive === "christmas";
