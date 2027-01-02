// 変換の中心部。ファイルやブラウザーの起動には触れず、呼ぶ側が渡す関数だけを使う。
// そのため、コマンド、サーバー、ブラウザーの中のどこからでも同じように呼べる。
export { convert, type ConvertOptions, type Diagram, type DiagramSource } from "./render.ts";
export { SpecError, VersionError, type Lang } from "./error.ts";
export { VERSION } from "./version.ts";
export { builtinThemes, resolveTheme, themeSchema, type LoadFile, type Theme } from "./theme.ts";
export { readTemplate, type Template, type TemplateSheet } from "./template.ts";
