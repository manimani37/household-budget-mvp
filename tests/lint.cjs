const { createRequire } = require("node:module");
const path = require("node:path");
const tools = createRequire(path.resolve("work/tools/package.json"));
const { ESLint } = tools("eslint");
const tseslint = tools("typescript-eslint");
async function run() {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: tseslint.configs.recommended,
  });
  const results = await eslint.lintFiles(["src/**/*.{ts,tsx}"]);
  const formatter = await eslint.loadFormatter("stylish");
  console.log(formatter.format(results));
  if (results.some((x) => x.errorCount)) process.exitCode = 1;
  else console.log(results.length + " files checked");
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
