import ExpoModulesCore
import UIKit

/// iOS only allows switching between alternate icons bundled with the app
/// (registered by the withAppDisguise config plugin). The app name cannot change at runtime.
public class AppDisguiseModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AppDisguise")

    Constant("canChangeName") { false }
    Constant("canPinShortcut") { false }

    AsyncFunction("getCurrent") { (_: [String]) -> String in
      return UIApplication.shared.alternateIconName ?? "default"
    }.runOnQueue(.main)

    AsyncFunction("setDisguise") { (id: String, ids: [String], promise: Promise) in
      guard UIApplication.shared.supportsAlternateIcons else {
        promise.reject("ERR_NOT_SUPPORTED", "This device does not support alternate app icons")
        return
      }
      guard id == "default" || ids.contains(id) else {
        promise.reject("ERR_UNKNOWN_DISGUISE", "Unknown preset: \(id)")
        return
      }
      let name: String? = id == "default" ? nil : id
      if UIApplication.shared.alternateIconName == name {
        promise.resolve(nil)
        return
      }
      UIApplication.shared.setAlternateIconName(name) { error in
        if let error = error {
          promise.reject("ERR_SET_ICON", error.localizedDescription)
        } else {
          promise.resolve(nil)
        }
      }
    }.runOnQueue(.main)

    AsyncFunction("isPinShortcutSupported") { () -> Bool in
      return false
    }

    AsyncFunction("pinShortcut") { (_: String, _: String) in
      throw Exception(name: "ERR_NOT_SUPPORTED", description: "Custom home-screen shortcuts are not available on iOS")
    }
  }
}
