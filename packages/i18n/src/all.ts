/** Every catalogue, bundled and added on import: for tests and tools. The desktop loads catalogues with `lazy.ts`. */
import { addCatalogue, en, LOCALES, type Locale, type Messages } from "./index.ts";
import { messages as ja } from "./locales/ja.ts";
import { messages as zhCN } from "./locales/zh-CN.ts";
import { messages as zhTW } from "./locales/zh-TW.ts";

export const CATALOGUES: Readonly<Record<Locale, Partial<Messages>>> = { en, "zh-CN": zhCN, "zh-TW": zhTW, ja };

for (const l of LOCALES) addCatalogue(l, CATALOGUES[l]);
