/** Installs happy-dom globals (window, document, ...) once per test process; preloaded by bunfig.toml, also imported first by DOM tests. */
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register({ url: "http://localhost/" });
