// Compiles React's test files (CommonJS or ES modules, with JSX and some Flow types) to plain
// CommonJS once, before the workers start: esbuild cannot run inside the jsdom environment. The
// harness runs the compiled copies.
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { transformSync as babel } from '@babel/core'
import { transformSync } from 'esbuild'

// Takes the Flow types out of a file, for esbuild, which does not read them.
const stripFlow = {
  visitor: {
    'TypeAnnotation|TypeParameterDeclaration|TypeParameterInstantiation'(path: any) {
      path.remove()
    },
    'TypeAlias|OpaqueType|InterfaceDeclaration|DeclareVariable|DeclareFunction|DeclareClass|DeclareModule|DeclareTypeAlias|DeclareExportDeclaration'(path: any) {
      path.remove()
    },
    TypeCastExpression(path: any) {
      path.replaceWith(path.node.expression)
    },
    ImportDeclaration(path: any) {
      if (path.node.importKind === 'type' || path.node.importKind === 'typeof') path.remove()
    },
    'Function|ClassMethod|ClassPrivateMethod'(path: any) {
      path.node.predicate = null
      path.node.returnType = null
    },
    'ClassProperty|ClassPrivateProperty'(path: any) {
      path.node.variance = null
      if (path.node.declare || (path.node.value == null && path.node.typeAnnotation)) path.remove()
    },
    Identifier(path: any) {
      path.node.optional = false
    },
  },
}

function compile(source: string, file: string) {
  const options = {
    loader: 'jsx' as const,
    format: 'cjs' as const,
    jsx: 'automatic' as const,
    jsxDev: true,
    // A runtime that the harness looks up when an element is created (as React's Jest setup does).
    jsxImportSource: '@@lazy',
    sourcefile: file,
    sourcemap: 'inline' as const,
    target: 'es2022',
  }
  try {
    return transformSync(source, options).code
  } catch {}
  try {
    // Flow types that are also TypeScript (`x as T`, which Babel's Flow parser does not read).
    return transformSync(source, { ...options, loader: 'tsx' }).code
  } catch {
    const plain = babel(source, {
      filename: file,
      babelrc: false,
      configFile: false,
      parserOpts: { plugins: ['jsx', 'flow'] },
      plugins: [stripFlow as any],
      retainLines: true,
    })!.code!
    return transformSync(plain, options).code
  }
}

export default function setup({ config }: { config: { root: string } }) {
  const base = join(config.root, '.react-tests', 'packages')
  const out = join(config.root, '.react-tests', '.compiled')
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const p = join(dir, name)
      return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : []
    })
  for (const file of walk(base)) {
    const target = join(out, relative(base, file))
    let code: string
    try {
      code = compile(readFileSync(file, 'utf8'), file)
    } catch (e: any) {
      code = `throw new Error(${JSON.stringify(`react-suite: cannot compile: ${e.message}`)})`
    }
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, code)
  }
}
