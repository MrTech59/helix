package com.android.helix

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.util.Log
import android.util.Size
import android.view.MotionEvent
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

class QrScannerActivity : AppCompatActivity() {
    companion object {
        const val EXTRA_RESULT_RAW = "com.android.helix.QR_RESULT_RAW"
        private const val TAG = "HelixQrScanner"
    }

    private lateinit var previewView: PreviewView
    private lateinit var permissionPanel: LinearLayout
    private lateinit var permissionText: TextView
    private lateinit var permissionButton: Button
    private lateinit var analysisExecutor: ExecutorService
    private var cameraStarted = false
    private var resultDelivered = false

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            permissionPanel.visibility = View.GONE
            startCamera()
        } else {
            showPermissionPanel()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_qr_scanner)
        previewView = findViewById(R.id.previewView)
        permissionPanel = findViewById(R.id.permissionPanel)
        permissionText = findViewById(R.id.permissionText)
        permissionButton = findViewById(R.id.permissionButton)
        findViewById<Button>(R.id.cancelButton).setOnClickListener { finish() }
        analysisExecutor = Executors.newSingleThreadExecutor()

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            startCamera()
        } else {
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    override fun onResume() {
        super.onResume()
        if (!cameraStarted &&
            permissionPanel.visibility == View.VISIBLE &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            permissionPanel.visibility = View.GONE
            startCamera()
        }
    }

    private fun showPermissionPanel() {
        permissionPanel.visibility = View.VISIBLE
        val canAskAgain = shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
        permissionText.setText(R.string.qr_scanner_permission_required)
        permissionButton.setText(
            if (canAskAgain) R.string.qr_scanner_allow_camera else R.string.qr_scanner_open_settings,
        )
        permissionButton.setOnClickListener {
            if (canAskAgain) {
                permissionLauncher.launch(Manifest.permission.CAMERA)
            } else {
                val intent = Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:$packageName"),
                )
                runCatching { startActivity(intent) }
            }
        }
    }

    private fun startCamera() {
        if (cameraStarted) return
        val providerFuture = ProcessCameraProvider.getInstance(this)
        providerFuture.addListener(
            {
                try {
                    val provider = providerFuture.get()
                    val resolutionSelector = ResolutionSelector.Builder()
                        .setResolutionStrategy(
                            ResolutionStrategy(
                                Size(1280, 720),
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER,
                            ),
                        )
                        .build()
                    val preview = Preview.Builder()
                        .setResolutionSelector(resolutionSelector)
                        .build()
                        .also { previewUseCase ->
                            previewUseCase.setSurfaceProvider(previewView.surfaceProvider)
                        }
                    val analysis = ImageAnalysis.Builder()
                        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                        .setResolutionSelector(resolutionSelector)
                        .build()
                    analysis.setAnalyzer(
                        analysisExecutor,
                        QrCodeAnalyzer { raw ->
                            if (!resultDelivered) {
                                resultDelivered = true
                                runOnUiThread {
                                    if (!isFinishing && !isDestroyed) {
                                        setResult(
                                            RESULT_OK,
                                            Intent().putExtra(EXTRA_RESULT_RAW, raw),
                                        )
                                        finish()
                                    }
                                }
                            }
                        },
                    )
                    val selector = when {
                        provider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA) ->
                            CameraSelector.DEFAULT_BACK_CAMERA
                        provider.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA) ->
                            CameraSelector.DEFAULT_FRONT_CAMERA
                        else -> null
                    }
                    if (selector == null) {
                        Toast.makeText(
                            this,
                            R.string.qr_scanner_camera_unavailable,
                            Toast.LENGTH_SHORT,
                        ).show()
                        finish()
                        return@addListener
                    }
                    provider.unbindAll()
                    val camera = provider.bindToLifecycle(this, selector, preview, analysis)
                    previewView.post {
                        if (!isFinishing && !isDestroyed && previewView.width > 0 &&
                            previewView.height > 0
                        ) {
                            val center = previewView.meteringPointFactory.createPoint(
                                previewView.width / 2f,
                                previewView.height / 2f,
                            )
                            camera.cameraControl.startFocusAndMetering(
                                FocusMeteringAction.Builder(center).build(),
                            )
                        }
                    }
                    previewView.setOnTouchListener { _, event ->
                        if (event.action == MotionEvent.ACTION_UP) {
                            val point = previewView.meteringPointFactory.createPoint(
                                event.x,
                                event.y,
                            )
                            camera.cameraControl.startFocusAndMetering(
                                FocusMeteringAction.Builder(
                                    point,
                                    FocusMeteringAction.FLAG_AF or FocusMeteringAction.FLAG_AE,
                                ).build(),
                            )
                        }
                        true
                    }
                    cameraStarted = true
                } catch (t: Throwable) {
                    Log.e(TAG, "Failed to start camera", t)
                    Toast.makeText(
                        this,
                        R.string.qr_scanner_camera_unavailable,
                        Toast.LENGTH_SHORT,
                    ).show()
                    finish()
                }
            },
            ContextCompat.getMainExecutor(this),
        )
    }

    override fun onDestroy() {
        super.onDestroy()
        if (::analysisExecutor.isInitialized) {
            analysisExecutor.shutdown()
        }
    }
}
