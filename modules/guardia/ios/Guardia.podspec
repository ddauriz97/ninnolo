Pod::Spec.new do |s|
  s.name           = 'Guardia'
  s.version        = '1.0.0'
  s.summary        = 'Ascolto a schermo spento e allarme di Ninnolo'
  s.description    = 'Sessione audio, orologio in background e allarme se il collegamento cade.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.swift_version  = '5.9'
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.dependency 'JitsiWebRTC'

  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
