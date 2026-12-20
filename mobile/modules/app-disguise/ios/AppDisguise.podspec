Pod::Spec.new do |s|
  s.name           = 'AppDisguise'
  s.version        = '1.0.0'
  s.summary        = 'Alternate app icons'
  s.description    = 'Switches between alternate app icons registered by the withAppDisguise config plugin.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = "**/*.{h,m,mm,swift}"
end
