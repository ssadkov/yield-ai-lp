const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')
require('./scripts/build-verifier.cjs')()

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

// Cache transforms per project; the machine-wide Metro cache can serve stale transforms from other projects.
config.cacheStores = ({ FileStore }) => [
  new FileStore({ root: path.join(__dirname, 'node_modules', '.cache', 'metro') }),
]

// Shared pure TypeScript from packages/core (tx inspector, types). Only dependency-free files are imported.
config.watchFolders = [path.resolve(__dirname, '../packages/core/src')]

module.exports = config
