// SDK 55 availability backport for Xcode 27. Keep iOS 15.1 support.
const fs=require('node:fs');
const path=require('node:path');
const file=path.join(__dirname,'../node_modules/expo-router/ios/LinkPreview/LinkPreviewNativeActionView.swift');
const source=fs.readFileSync(file,'utf8');
const before='if let subtitle = subtitle {\n      baseUiAction.subtitle = subtitle';
const after='if #available(iOS 16.0, *), let subtitle = subtitle {\n      baseUiAction.subtitle = subtitle';
if(!source.includes(before)&&!source.includes(after)) throw new Error('Review Expo Router Xcode 27 patch against the installed version');
if(source.includes(before)) fs.writeFileSync(file,source.replace(before,after));
