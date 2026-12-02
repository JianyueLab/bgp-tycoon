/** Import first in DOM tests: installs happy-dom globals (window, document, ...) once per test process. */
import { GlobalRegistrator } from "@happy-dom/global-registrator";

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register({ url: "http://localhost/" });
