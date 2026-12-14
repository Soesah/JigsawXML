import ts from 'typescript';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

function check(diagnostics) {
  if (!diagnostics.length) return;
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: path => path, getCurrentDirectory: ts.sys.getCurrentDirectory, getNewLine: () => '\n',
  }));
  process.exit(1);
}
const config = ts.readConfigFile('tsconfig.build.json', ts.sys.readFile);
check(config.error ? [config.error] : []);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd(), {
  declaration: true, emitDeclarationOnly: true, outDir: resolve('dist/types'),
});
check(parsed.errors);
const program = ts.createProgram(parsed.fileNames, parsed.options);
check(ts.getPreEmitDiagnostics(program));
const result = program.emit(undefined, undefined, undefined, true, {
  afterDeclarations: [context => {
    const specifier = value => ts.isStringLiteral(value) && /^\.{1,2}\//.test(value.text) &&
      !/\.(?:[cm]?js|json)$/i.test(value.text) ? ts.factory.createStringLiteral(`${value.text}.js`) : value;
    const visit = node => {
      if (ts.isImportDeclaration(node)) {
        // CSS is extracted by Vite; it is not a dependency of the public types.
        if (!node.importClause && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text.endsWith('.css')) return undefined;
        return ts.factory.updateImportDeclaration(node, node.modifiers, node.importClause, specifier(node.moduleSpecifier), node.attributes);
      }
      if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
        return ts.factory.updateExportDeclaration(node, node.modifiers, node.isTypeOnly, node.exportClause,
          specifier(node.moduleSpecifier), node.attributes);
      }
      if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
        return ts.factory.updateImportTypeNode(node, ts.factory.createLiteralTypeNode(specifier(node.argument.literal)),
          node.attributes, node.qualifier, node.typeArguments, node.isTypeOf);
      }
      return ts.visitEachChild(node, visit, context);
    };
    return source => ts.visitNode(source, visit);
  }],
});
check(result.diagnostics);
if (result.emitSkipped) throw new Error('Failed to emit the package declarations.');
writeFileSync(resolve('dist/types/style.d.ts'), 'export {};\n');
