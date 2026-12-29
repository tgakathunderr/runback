import { xml } from './shells.js';

/** The oldest iOS the game runs on. */
const SYSTEM = '16.0';
/** Text inside quotes in a project file. */
const quote = (s) => `"${String(s).replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n')}"`;
/** Xcode replaces $(NAME) in its settings files, which no game's name should set off. */
const plain = (s) => s.replace(/\$+(?=[({])/g, '');
/** Objects in a project file are told apart by 24 characters. */
const key = (n) => `52554E4241434B${n.toString(16).toUpperCase().padStart(10, '0')}`;

const swift = `import SwiftUI
import WebKit

@main
struct GameApp: App {
  var body: some Scene {
    WindowGroup { GameView().ignoresSafeArea().statusBarHidden(true).persistentSystemOverlays(.hidden).background(Color.black) }
  }
}

/// Shows the game, which is one page inside the app, on the whole screen.
struct GameView: UIViewRepresentable {
  func makeCoordinator() -> Keeper { Keeper() }

  func makeUIView(context: Context) -> WKWebView {
    let settings = WKWebViewConfiguration()
    settings.allowsInlineMediaPlayback = true
    settings.mediaTypesRequiringUserActionForPlayback = []
    let view = WKWebView(frame: .zero, configuration: settings)
    view.navigationDelegate = context.coordinator
    view.isOpaque = false
    view.backgroundColor = .black
    view.scrollView.isScrollEnabled = false
    view.scrollView.contentInsetAdjustmentBehavior = .never
    UIApplication.shared.isIdleTimerDisabled = true
    if let page = Bundle.main.url(forResource: "index", withExtension: "html") {
      view.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
    }
    return view
  }

  func updateUIView(_ view: WKWebView, context: Context) {}
}

/// Brings the game back when the system has stopped it to save memory.
final class Keeper: NSObject, WKNavigationDelegate {
  func webViewWebContentProcessDidTerminate(_ view: WKWebView) { view.reload() }
}
`;
const info = ({ name, wide }) => {
  const turns = wide ? ['LandscapeLeft', 'LandscapeRight'] : ['Portrait'], list = (all) => `<array>${all.map((x) => `<string>${x}</string>`).join('')}</array>`, text = (s) => `<string>${s}</string>`;
  const fields = {
    CFBundleName: text(xml(plain(name))), CFBundleDisplayName: text(xml(plain(name))), CFBundleIdentifier: text('$(PRODUCT_BUNDLE_IDENTIFIER)'), CFBundleExecutable: text('$(EXECUTABLE_NAME)'), CFBundlePackageType: text('APPL'), CFBundleInfoDictionaryVersion: text('6.0'),
    CFBundleShortVersionString: text('$(MARKETING_VERSION)'), CFBundleVersion: text('$(CURRENT_PROJECT_VERSION)'), CFBundleDevelopmentRegion: text('$(DEVELOPMENT_LANGUAGE)'), LSApplicationCategoryType: text('public.app-category.games'), LSRequiresIPhoneOS: '<true/>', UILaunchScreen: '<dict/>',
    UIRequiresFullScreen: '<true/>', UIStatusBarHidden: '<true/>', UISupportedInterfaceOrientations: list(turns.map((x) => `UIInterfaceOrientation${x}`)), ITSAppUsesNonExemptEncryption: '<false/>',
  };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>\n${Object.entries(fields).map(([k, v]) => `  <key>${k}</key>${v}`).join('\n')}\n</dict></plist>\n`;
};

const table = (o) => `{${Object.entries(o).map(([k, x]) => ` ${k} = ${x};`).join('')} }`, list = (all) => `(${all.map((x) => ` ${x},`).join('')} )`;
/** Everything Xcode wants to know: which files there are, how to build them, and with which settings. */
function project(id) {
  const [root, target, sources, frameworks, resources, all, game, products, app, code, page, looks, facts, codeIn, pageIn, looksIn, list1, list2, debug1, release1, debug2, release2] = Array.from({ length: 22 }, (_, i) => key(i + 1));
  const file = (type, path) => ({ isa: 'PBXFileReference', lastKnownFileType: type, path: quote(path), sourceTree: '"<group>"' }), phase = (isa, files) => ({ isa, buildActionMask: 2147483647, files: list(files), runOnlyForDeploymentPostprocessing: 0 });
  const settings = (name, buildSettings) => ({ isa: 'XCBuildConfiguration', buildSettings: table(buildSettings), name }), choice = (a, b) => ({ isa: 'XCConfigurationList', buildConfigurations: list([a, b]), defaultConfigurationIsVisible: 0, defaultConfigurationName: 'Release' });
  const common = { ALWAYS_SEARCH_USER_PATHS: 'NO', CLANG_ENABLE_OBJC_ARC: 'YES', IPHONEOS_DEPLOYMENT_TARGET: SYSTEM, SDKROOT: 'iphoneos', SWIFT_VERSION: '5.0', TARGETED_DEVICE_FAMILY: '"1,2"' };
  const mine = { ASSETCATALOG_COMPILER_APPICON_NAME: 'AppIcon', CODE_SIGN_STYLE: 'Automatic', CURRENT_PROJECT_VERSION: 1, GENERATE_INFOPLIST_FILE: 'NO', INFOPLIST_FILE: 'Game/Info.plist', LD_RUNPATH_SEARCH_PATHS: '"$(inherited) @executable_path/Frameworks"', MARKETING_VERSION: '1.0', PRODUCT_BUNDLE_IDENTIFIER: quote(id), PRODUCT_NAME: '"$(TARGET_NAME)"' };
  const objects = {
    [root]: { isa: 'PBXProject', attributes: '{ LastUpgradeCheck = 1600; }', buildConfigurationList: list1, compatibilityVersion: '"Xcode 14.0"', developmentRegion: 'en', hasScannedForEncodings: 0, knownRegions: list(['en', 'Base']), mainGroup: all, productRefGroup: products, projectDirPath: '""', projectRoot: '""', targets: list([target]) },
    [target]: { isa: 'PBXNativeTarget', buildConfigurationList: list2, buildPhases: list([sources, frameworks, resources]), buildRules: list([]), dependencies: list([]), name: 'Game', productName: 'Game', productReference: app, productType: '"com.apple.product-type.application"' },
    [sources]: phase('PBXSourcesBuildPhase', [codeIn]), [frameworks]: phase('PBXFrameworksBuildPhase', []), [resources]: phase('PBXResourcesBuildPhase', [pageIn, looksIn]),
    [all]: { isa: 'PBXGroup', children: list([game, products]), sourceTree: '"<group>"' }, [game]: { isa: 'PBXGroup', children: list([code, page, looks, facts]), path: 'Game', sourceTree: '"<group>"' }, [products]: { isa: 'PBXGroup', children: list([app]), name: 'Products', sourceTree: '"<group>"' },
    [app]: { isa: 'PBXFileReference', explicitFileType: 'wrapper.application', includeInIndex: 0, path: 'Game.app', sourceTree: 'BUILT_PRODUCTS_DIR' }, [code]: file('sourcecode.swift', 'GameApp.swift'), [page]: file('text.html', 'index.html'), [looks]: file('folder.assetcatalog', 'Assets.xcassets'), [facts]: file('text.plist.xml', 'Info.plist'),
    [codeIn]: { isa: 'PBXBuildFile', fileRef: code }, [pageIn]: { isa: 'PBXBuildFile', fileRef: page }, [looksIn]: { isa: 'PBXBuildFile', fileRef: looks },
    [list1]: choice(debug1, release1), [list2]: choice(debug2, release2),
    [debug1]: settings('Debug', { ...common, ONLY_ACTIVE_ARCH: 'YES', SWIFT_OPTIMIZATION_LEVEL: '"-Onone"' }), [release1]: settings('Release', { ...common, SWIFT_COMPILATION_MODE: 'wholemodule', VALIDATE_PRODUCT: 'YES' }), [debug2]: settings('Debug', mine), [release2]: settings('Release', mine),
  };
  return `// !$*UTF8*$!\n{\n  archiveVersion = 1;\n  classes = {};\n  objectVersion = 56;\n  objects = {\n${Object.entries(objects).map(([k, o]) => `    ${k} = ${table(o)};`).join('\n')}\n  };\n  rootObject = ${root};\n}\n`;
}

const catalog = { author: 'xcode', version: 1 }, json = (x) => `${JSON.stringify(x, null, 2)}\n`;
/** An Xcode project for iPhone and iPad around the system's web view, without any library. The page and the icon are added by the build. */
export const xcode = (g) => ({
  'Game.xcodeproj/project.pbxproj': project(g.id.replaceAll('_', '-')),
  'Game/GameApp.swift': swift,
  'Game/Info.plist': info(g),
  'Game/Assets.xcassets/Contents.json': json({ info: catalog }),
  'Game/Assets.xcassets/AppIcon.appiconset/Contents.json': json({ images: [{ filename: 'icon.png', idiom: 'universal', platform: 'ios', size: '1024x1024' }], info: catalog }),
});
