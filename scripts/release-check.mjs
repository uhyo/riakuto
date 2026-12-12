// Run by .github/workflows/release.yml before it publishes: the pushed tag has to be `v` and the version in
// package.json, and CHANGELOG.md has to have a section for that version. Writes that section to the file
// named by the second argument, for the GitHub release's notes.
// Usage: node scripts/release-check.mjs v0.1.0 notes.md
import { readFileSync, writeFileSync } from 'node:fs'

const [tag, notesPath] = process.argv.slice(2)
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const fail = (message) => {
  console.error(message)
  process.exit(1)
}

if (tag !== `v${version}`) fail(`the tag is ${tag}, but package.json says ${version}: expected v${version}`)
if (version === '0.0.0') fail('package.json still has version 0.0.0')

const changelog = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8')
const sections = changelog.split(/^## /m).slice(1)
const section = sections.find((s) => s.split('\n')[0].trim().replace(/^\[|\].*$|\s.*$/g, '') === version)
if (!section) fail(`CHANGELOG.md has no "## ${version}" section`)
const notes = section.slice(section.indexOf('\n') + 1).trim()
if (!notes) fail(`the "## ${version}" section of CHANGELOG.md is empty`)

if (notesPath) writeFileSync(notesPath, notes + '\n')
console.log(`${tag}: package.json and CHANGELOG.md agree`)
