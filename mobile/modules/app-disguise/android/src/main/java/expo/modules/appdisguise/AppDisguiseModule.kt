package expo.modules.appdisguise

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val ALIAS_PREFIX = "Disguise_"

class AppDisguiseModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun component(id: String) = ComponentName(context.packageName, "${context.packageName}.$ALIAS_PREFIX$id")

  private fun isEnabled(id: String): Boolean {
    val state = context.packageManager.getComponentEnabledSetting(component(id))
    return when (state) {
      PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
      PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> id == "default" // manifest default
      else -> false
    }
  }

  override fun definition() = ModuleDefinition {
    Name("AppDisguise")

    Constant("canChangeName") { true }
    Constant("canPinShortcut") { true }

    /** Returns the preset currently shown in the launcher. */
    AsyncFunction("getCurrent") { ids: List<String> ->
      (listOf("default") + ids).firstOrNull { isEnabled(it) } ?: "default"
    }

    /**
     * Enables the chosen launcher alias and disables the rest. The launcher refreshes within
     * a few seconds; some launchers close the app while doing so.
     */
    AsyncFunction("setDisguise") { id: String, ids: List<String> ->
      val all = listOf("default") + ids
      if (id !in all) throw CodedException("ERR_UNKNOWN_DISGUISE", "Unknown preset: $id", null)
      val pm = context.packageManager
      // Enable the new entry first so there is never a moment with no launcher icon.
      pm.setComponentEnabledSetting(
        component(id),
        PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
        PackageManager.DONT_KILL_APP
      )
      for (other in all) {
        if (other == id) continue
        pm.setComponentEnabledSetting(
          component(other),
          PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
          PackageManager.DONT_KILL_APP
        )
      }
    }

    AsyncFunction("isPinShortcutSupported") {
      ShortcutManagerCompat.isRequestPinShortcutSupported(context)
    }

    /**
     * Asks the launcher to add a home-screen shortcut with any name and picture.
     * Android shows its own confirmation ("Add to home screen?").
     */
    AsyncFunction("pinShortcut") { label: String, imageUri: String ->
      val ctx = context
      if (!ShortcutManagerCompat.isRequestPinShortcutSupported(ctx)) {
        throw CodedException("ERR_NOT_SUPPORTED", "This phone's home screen does not support custom shortcuts", null)
      }
      val bitmap = loadSquareBitmap(ctx, Uri.parse(imageUri))
        ?: throw CodedException("ERR_IMAGE", "Could not read the selected image", null)
      // Point at MainActivity itself (not a launcher alias) so the shortcut keeps working
      // when the user later switches to another preset.
      val launch = Intent(Intent.ACTION_MAIN)
        .setComponent(ComponentName(ctx.packageName, "${ctx.packageName}.MainActivity"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
      val info = ShortcutInfoCompat.Builder(ctx, "custom-${System.currentTimeMillis()}")
        .setShortLabel(label.take(25))
        .setLongLabel(label.take(50))
        .setIcon(IconCompat.createWithBitmap(bitmap))
        .setIntent(launch)
        .build()
      ShortcutManagerCompat.requestPinShortcut(ctx, info, null)
    }
  }

  private fun loadSquareBitmap(ctx: Context, uri: Uri): Bitmap? {
    val raw = ctx.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it) }
      ?: uri.path?.let { BitmapFactory.decodeFile(it) }
      ?: return null
    val side = minOf(raw.width, raw.height)
    val square = Bitmap.createBitmap(raw, (raw.width - side) / 2, (raw.height - side) / 2, side, side)
    return Bitmap.createScaledBitmap(square, 192, 192, true)
  }
}
