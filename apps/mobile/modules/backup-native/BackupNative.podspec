Pod::Spec.new do |s|
  s.name           = 'BackupNative'
  s.version        = '1.0.0'
  s.summary        = 'What a backup needs of the iPhone itself'
  s.description    = "scrypt's mixing in Swift, and a written file forced onto the stick (docs/backups.md)"
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '15.1'
  }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.0'

  s.dependency 'ExpoModulesCore'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  # The module's own sources only: ios/Package.swift and ios/Tests are the XCTest package that runs
  # Pure/ against test-vectors.json, and ios/.build is where it builds.
  s.source_files = 'ios/*.swift', 'ios/Pure/*.swift'
  s.exclude_files = 'ios/Package.swift', 'ios/Tests/**/*', 'ios/.build/**/*'
end
