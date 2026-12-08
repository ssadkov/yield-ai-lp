// Signs the Android release build with the Yield AI LP upload key.
//
// The keystore and its passwords never live in this repo. Gradle reads them
// from a properties file: $YIELDAI_LP_SIGNING_PROPERTIES, or by default
// ~/.yieldai-keys/yield-ai-lp-release.properties. Without that file the
// release build is signed with the debug key and Gradle prints a warning, so
// check the certificate (apksigner verify --print-certs) before publishing.
const { withAppBuildGradle } = require('expo/config-plugins')

const MARKER = '// yield-ai-lp:release-signing'

const LOADER = `${MARKER}
def yieldaiSigningFile = file(System.getenv('YIELDAI_LP_SIGNING_PROPERTIES') ?: "\${System.getProperty('user.home')}/.yieldai-keys/yield-ai-lp-release.properties")
def yieldaiSigning = new Properties()
if (yieldaiSigningFile.exists()) {
    yieldaiSigningFile.withInputStream { yieldaiSigning.load(it) }
} else {
    logger.warn("yield-ai-lp: \${yieldaiSigningFile} not found; release builds are signed with the DEBUG key")
}
def yieldaiHasReleaseKey = yieldaiSigning.getProperty('YIELDAI_LP_UPLOAD_STORE_FILE') != null
`

const RELEASE_CONFIG = `
        release {
            if (yieldaiHasReleaseKey) {
                storeFile file(yieldaiSigning.getProperty('YIELDAI_LP_UPLOAD_STORE_FILE'))
                storePassword yieldaiSigning.getProperty('YIELDAI_LP_UPLOAD_STORE_PASSWORD')
                keyAlias yieldaiSigning.getProperty('YIELDAI_LP_UPLOAD_KEY_ALIAS')
                keyPassword yieldaiSigning.getProperty('YIELDAI_LP_UPLOAD_KEY_PASSWORD')
            }
        }`

function applyReleaseSigning(gradle) {
  if (gradle.includes(MARKER)) return gradle
  let out = gradle.replace(/\nandroid \{/, `\n${LOADER}\nandroid {`)
  out = out.replace(/(signingConfigs \{\n\s+debug \{[\s\S]*?\n\s+\})/, `$1${RELEASE_CONFIG}`)
  out = out.replace(
    /(release \{\n(?:\s*\/\/[^\n]*\n)*)\s*signingConfig signingConfigs\.debug/,
    `$1            signingConfig yieldaiHasReleaseKey ? signingConfigs.release : signingConfigs.debug`,
  )
  const ok = out.includes(MARKER) && out.includes('signingConfigs.release :') && out.includes("getProperty('YIELDAI_LP_UPLOAD_KEY_ALIAS')")
  if (!ok) throw new Error('with-release-signing: android/app/build.gradle did not have the expected shape')
  return out
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (c) => {
    c.modResults.contents = applyReleaseSigning(c.modResults.contents)
    return c
  })
}
module.exports.applyReleaseSigning = applyReleaseSigning
