package org.schabi.newpipe.settings

import android.os.Bundle
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.preference.Preference
import org.schabi.newpipe.R
import org.schabi.newpipe.derx.DerxBanner
import org.schabi.newpipe.derx.DerxPrefs

class DerxSettingsFragment : BasePreferenceFragment() {

    private val pickBanner =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            if (uri != null) {
                val ok = DerxBanner.save(requireContext(), uri)
                toast(if (ok) R.string.derx_banner_saved else R.string.derx_banner_failed)
            }
        }

    override fun onCreatePreferences(savedInstanceState: Bundle?, rootKey: String?) {
        addPreferencesFromResource(R.xml.derx_settings)

        findPreference<Preference>(DerxPrefs.KEY_BANNER_PICK)?.setOnPreferenceClickListener {
            pickBanner.launch(arrayOf("image/*"))
            true
        }
        findPreference<Preference>(DerxPrefs.KEY_BANNER_CLEAR)?.setOnPreferenceClickListener {
            DerxBanner.clear(requireContext())
            toast(R.string.derx_banner_removed)
            true
        }
    }

    private fun toast(resId: Int) = Toast.makeText(requireContext(), resId, Toast.LENGTH_SHORT).show()
}
