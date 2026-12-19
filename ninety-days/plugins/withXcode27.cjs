const {withAppDelegate,withInfoPlist,withDangerousMod}=require('expo/config-plugins');
const fs=require('node:fs');
const path=require('node:path');
module.exports=function withXcode27(config) {
 config=withInfoPlist(config,c=>{
  c.modResults.UIApplicationSceneManifest={UIApplicationSupportsMultipleScenes:false,UISceneConfigurations:{UIWindowSceneSessionRoleApplication:[{UISceneConfigurationName:'Default Configuration',UISceneDelegateClassName:'$(PRODUCT_MODULE_NAME).SceneDelegate'}]}};
  return c;
 });
 config=withAppDelegate(config,c=>{
  let source=c.modResults.contents;
  if(source.includes('class SceneDelegate:')) return c;
  source=source.replace('import ReactAppDependencyProvider','import ReactAppDependencyProvider');
  source=source.replace('var window: UIWindow?','var window: UIWindow?\n  var savedLaunchOptions: [UIApplication.LaunchOptionsKey: Any]?');
  const start=source.indexOf('#if os(iOS) || os(tvOS)');
  const end=source.indexOf('#endif',start);
  if(start<0||end<0||!source.slice(start,end).includes('factory.startReactNative')) throw new Error('Review Xcode27 scene migration for this Expo template');
  source=source.slice(0,start)+'savedLaunchOptions = launchOptions\n'+source.slice(end+6);
  source+='\n'+fs.readFileSync(path.join(__dirname,'SceneDelegate.swift'),'utf8');
  c.modResults.contents=source;return c;
 });
 return withDangerousMod(config,['ios',async c=>{
  const file=path.join(c.modRequest.platformProjectRoot,'Podfile');
  let source=fs.readFileSync(file,'utf8');
  if(!source.includes('# Xcode 27 rejects')) source=source.replace('post_install do |installer|',`post_install do |installer|
    # Xcode 27 rejects resource bundles with unsupported deployment targets.
    installer.pods_project.targets.each do |target|
      target.build_configurations.each do |configuration|
        value = configuration.build_settings['IPHONEOS_DEPLOYMENT_TARGET']
        if value && Gem::Version.new(value) < Gem::Version.new('15.1')
          configuration.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '15.1'
        end
      end
    end`);
  fs.writeFileSync(file,source);return c;
 }]);
};
