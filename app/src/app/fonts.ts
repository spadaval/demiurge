// The app's two faces, self-hosted so it works offline: Literata for the
// writer's words, Schibsted Grotesk for the interface. Both are variable
// fonts, and each file declares every subset with a unicode-range, so
// browsers fetch only what the text uses.
import "@fontsource-variable/literata/opsz.css";
import "@fontsource-variable/literata/opsz-italic.css";
import "@fontsource-variable/schibsted-grotesk/wght.css";
import "@fontsource-variable/schibsted-grotesk/wght-italic.css";
