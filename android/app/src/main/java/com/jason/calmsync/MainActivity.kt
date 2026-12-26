package com.jason.calmsync

import android.Manifest
import android.animation.ObjectAnimator
import android.animation.PropertyValuesHolder
import android.animation.ValueAnimator
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.animation.AccelerateDecelerateInterpolator
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import com.presagetech.smartspectra.CameraSelection
import com.presagetech.smartspectra.ProcessingStatus
import com.presagetech.smartspectra.SmartSpectraConfig
import com.presagetech.smartspectra.SmartSpectraSdk
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private companion object {
        const val PREFS_NAME = "calmsync_prefs"
        const val PREF_API_KEY = "api_key"
        const val PREF_HISTORY = "history"
        const val MAX_HISTORY = 5

        val BG_COLOR = 0xFF0B1018.toInt()
        val CARD_COLOR = 0xFF121A26.toInt()
        val BORDER_COLOR = 0xFF233146.toInt()
        val TEXT_PRIMARY = 0xFFE8EEF7.toInt()
        val TEXT_MUTED = 0xFF93A4BC.toInt()
        val ACCENT = 0xFF38BDF8.toInt()
        val OK_GREEN = 0xFF34D399.toInt()
        val WARN_AMBER = 0xFFFBBF24.toInt()
        val ERR_RED = 0xFFF87171.toInt()
    }

    private val sdk by lazy { SmartSpectraSdk.shared }
    private val prefs by lazy { getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE) }
    private val handler = Handler(Looper.getMainLooper())

    private lateinit var consentContainer: LinearLayout
    private lateinit var workspaceContainer: LinearLayout
    private lateinit var apiKeyInput: EditText
    private lateinit var consentCheck: CheckBox
    private lateinit var continueButton: Button

    private lateinit var previewView: PreviewView
    private lateinit var statePill: TextView
    private lateinit var statusPill: TextView
    private lateinit var validationText: TextView
    private lateinit var errorBanner: TextView
    private lateinit var timerText: TextView
    private lateinit var ringContainer: FrameLayout
    private lateinit var ringPhaseText: TextView
    private lateinit var ringBrText: TextView
    private lateinit var coachTipText: TextView
    private lateinit var statBrText: TextView
    private lateinit var statHrText: TextView
    private lateinit var statAvgText: TextView
    private lateinit var statScoreText: TextView
    private lateinit var summaryText: TextView
    private lateinit var historyText: TextView
    private lateinit var cardioCheck: CheckBox
    private lateinit var startStopButton: Button
    private lateinit var duration30Button: Button
    private lateinit var duration5mButton: Button
    private lateinit var duration25mButton: Button
    private lateinit var plethGraph: SignalGraphView
    private lateinit var brGraph: SignalGraphView

    private var selectedDurationSec = 30
    private var endElapsedMs = 0L
    private var sessionActive = false
    private var isStopping = false
    private var inhalePhase = true
    private var latestChestTs = Long.MIN_VALUE
    private var latestBrTs = Long.MIN_VALUE
    private var latestHr: Float? = null
    private val sessionBrValues = ArrayList<Float>()
    private var ringAnimator: ObjectAnimator? = null
    private var activeApiKey = ""

    private val tickRunnable = object : Runnable {
        override fun run() {
            if (!sessionActive) return
            val leftSec = max(0L, (endElapsedMs - SystemClock.elapsedRealtime() + 999L) / 1000L)
            timerText.text = formatTime(leftSec.toInt())
            if (leftSec <= 0L) {
                finishSession(completed = true, reason = "Done")
                return
            }
            handler.postDelayed(this, 250L)
        }
    }

    private val pacerRunnable = object : Runnable {
        override fun run() {
            if (!sessionActive) return
            inhalePhase = !inhalePhase
            ringPhaseText.text = if (inhalePhase) "INHALE" else "EXHALE"
            handler.postDelayed(this, 4000L)
        }
    }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            beginSdkSession()
        } else {
            showError("Camera permission is required for live breathing guidance.")
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        buildUi()
        bindSdk()

        val initialKey = prefs.getString(PREF_API_KEY, "")?.ifBlank { BuildConfig.PRESAGE_API_KEY }
            ?: BuildConfig.PRESAGE_API_KEY
        apiKeyInput.setText(initialKey)
        updateContinueEnabled()
        renderHistory()
        updateDurationButtons()
        timerText.text = formatTime(selectedDurationSec)
    }

    override fun onPause() {
        super.onPause()
        if (sessionActive) {
            finishSession(completed = false, reason = "Paused")
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        stopLoops()
        stopRingAnimation()
    }

    private fun buildUi() {
        val root = FrameLayout(this).apply { setBackgroundColor(BG_COLOR) }
        val scroll = ScrollView(this).apply { isFillViewport = true }
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(12), dp(16), dp(20))
        }
        scroll.addView(content)
        root.addView(scroll)

        val header = horizontalRow().apply { gravity = Gravity.CENTER_VERTICAL }
        val titleCol = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        titleCol.addView(label("CalmSync Focus Gate", 20f, TEXT_PRIMARY, true))
        titleCol.addView(label("Adaptive contactless focus & breathing companion", 12f, TEXT_MUTED, false))
        header.addView(titleCol, weightParams(1f, dp(8)))
        statePill = pill("Standby", TEXT_MUTED)
        header.addView(statePill)
        content.addView(header, matchWrap(bottom = dp(10)))

        errorBanner = label("", 13f, 0xFFFECACA.toInt(), false).apply {
            visibility = View.GONE
            background = roundedBox(0x33F87171, ERR_RED, 10)
            setPadding(dp(12), dp(10), dp(12), dp(10))
        }
        content.addView(errorBanner, matchWrap(bottom = dp(10)))

        consentContainer = buildConsentCard()
        content.addView(consentContainer, matchWrap(bottom = dp(12)))

        workspaceContainer = buildWorkspace().apply { visibility = View.GONE }
        content.addView(workspaceContainer, matchWrap())

        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            content.setPadding(
                dp(16) + bars.left,
                dp(12) + bars.top,
                dp(16) + bars.right,
                dp(20) + bars.bottom,
            )
            insets
        }
        setContentView(root)
        ViewCompat.requestApplyInsets(root)
    }

    private fun buildConsentCard(): LinearLayout {
        return card().apply {
            addView(label("Camera Consent & API Key", 16f, TEXT_PRIMARY, true))
            addView(
                label(
                    "CalmSync reads live breathing signals only during an active focus block. No video is saved or uploaded by this app.",
                    13f,
                    TEXT_MUTED,
                    false,
                ),
                matchWrap(top = dp(6), bottom = dp(12)),
            )
            addView(label("Presage SmartSpectra API Key", 12f, TEXT_MUTED, true))
            apiKeyInput = EditText(this@MainActivity).apply {
                hint = "Paste your Presage API key"
                setTextColor(TEXT_PRIMARY)
                setHintTextColor(TEXT_MUTED)
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
                background = roundedBox(0xFF0D1420.toInt(), BORDER_COLOR, 8)
                setPadding(dp(12), dp(10), dp(12), dp(10))
                setOnTextChanged { updateContinueEnabled() }
            }
            addView(apiKeyInput, matchWrap(top = dp(6), bottom = dp(10)))

            consentCheck = CheckBox(this@MainActivity).apply {
                text = "I understand this is a wellness aid (not medical advice) and consent to live camera sensing."
                setTextColor(TEXT_PRIMARY)
                buttonTintList = ColorStateList.valueOf(ACCENT)
                setOnCheckedChangeListener { _, _ -> updateContinueEnabled() }
            }
            addView(consentCheck, matchWrap(bottom = dp(12)))

            continueButton = primaryButton("Continue to Focus Gate").apply {
                isEnabled = false
                setOnClickListener {
                    activeApiKey = apiKeyInput.text.toString().trim()
                    prefs.edit().putString(PREF_API_KEY, activeApiKey).apply()
                    configureSdk()
                    consentContainer.visibility = View.GONE
                    workspaceContainer.visibility = View.VISIBLE
                }
            }
            addView(continueButton, matchWrap())
        }
    }

    private fun buildWorkspace(): LinearLayout {
        val wrap = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }

        val controlCard = card().apply {
            val topRow = horizontalRow()
            statusPill = pill("IDLE", TEXT_MUTED)
            timerText = label("00:30", 22f, TEXT_PRIMARY, true)
            topRow.addView(statusPill)
            topRow.addView(View(this@MainActivity), weightParams(1f))
            topRow.addView(timerText)
            addView(topRow, matchWrap(bottom = dp(10)))

            val durRow = horizontalRow()
            duration30Button = secondaryButton("30s").apply { setOnClickListener { selectDuration(30) } }
            duration5mButton = secondaryButton("5m").apply { setOnClickListener { selectDuration(300) } }
            duration25mButton = secondaryButton("25m").apply { setOnClickListener { selectDuration(1500) } }
            durRow.addView(duration30Button, weightParams(1f, dp(6)))
            durRow.addView(duration5mButton, weightParams(1f, dp(6)))
            durRow.addView(duration25mButton, weightParams(1f))
            addView(durRow, matchWrap(bottom = dp(8)))

            val optionsRow = horizontalRow().apply { gravity = Gravity.CENTER_VERTICAL }
            cardioCheck = CheckBox(this@MainActivity).apply {
                text = "Include Cardio"
                setTextColor(TEXT_PRIMARY)
                buttonTintList = ColorStateList.valueOf(ACCENT)
                setOnCheckedChangeListener { _, _ -> if (!sessionActive) configureSdk() }
            }
            optionsRow.addView(cardioCheck, weightParams(1f))
            val changeKeyBtn = secondaryButton("API Key").apply {
                setOnClickListener {
                    if (sessionActive) finishSession(completed = false, reason = "Stopped")
                    workspaceContainer.visibility = View.GONE
                    consentContainer.visibility = View.VISIBLE
                }
            }
            optionsRow.addView(changeKeyBtn)
            addView(optionsRow, matchWrap(bottom = dp(8)))

            startStopButton = primaryButton("Start Focus Block").apply {
                setOnClickListener { toggleSession() }
            }
            addView(startStopButton, matchWrap())
        }
        wrap.addView(controlCard, matchWrap(bottom = dp(10)))

        val pacerCard = card().apply {
            gravity = Gravity.CENTER_HORIZONTAL
            ringContainer = FrameLayout(this@MainActivity).apply {
                background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(0x2638BDF8)
                    setStroke(dp(3), ACCENT)
                }
            }
            val inner = LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
            }
            ringPhaseText = label("READY", 11f, ACCENT, true).apply { gravity = Gravity.CENTER }
            ringBrText = label("--", 28f, TEXT_PRIMARY, true).apply { gravity = Gravity.CENTER }
            inner.addView(ringPhaseText)
            inner.addView(ringBrText)
            inner.addView(label("BR/min", 11f, TEXT_MUTED, false).apply { gravity = Gravity.CENTER })
            ringContainer.addView(
                inner,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                ),
            )
            addView(ringContainer, LinearLayout.LayoutParams(dp(140), dp(140)).apply { bottomMargin = dp(8) })
            coachTipText = label("Keep face and upper chest visible in bright light.", 12f, TEXT_MUTED, false).apply {
                gravity = Gravity.CENTER
            }
            addView(coachTipText, matchWrap())
        }
        wrap.addView(pacerCard, matchWrap(bottom = dp(10)))

        val camCard = card().apply {
            val row = horizontalRow()
            row.addView(label("CAMERA PREVIEW", 11f, TEXT_MUTED, true), weightParams(1f))
            validationText = label("Ready", 11f, TEXT_MUTED, true)
            row.addView(validationText)
            addView(row, matchWrap(bottom = dp(6)))

            previewView = PreviewView(this@MainActivity).apply {
                setBackgroundColor(Color.BLACK)
                scaleType = PreviewView.ScaleType.FILL_CENTER
                implementationMode = PreviewView.ImplementationMode.COMPATIBLE
            }
            sdk.config.previewSurfaceProvider = previewView.surfaceProvider
            addView(previewView, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(220)))
        }
        wrap.addView(camCard, matchWrap(bottom = dp(10)))

        val row1 = horizontalRow()
        statBrText = label("-- BR/m", 18f, ACCENT, true)
        statHrText = label("-- BPM", 18f, TEXT_PRIMARY, true)
        row1.addView(statCard("Breathing", statBrText), weightParams(1f, dp(8)))
        row1.addView(statCard("Heart Rate", statHrText), weightParams(1f))
        wrap.addView(row1, matchWrap(bottom = dp(8)))

        val row2 = horizontalRow()
        statAvgText = label("--", 18f, TEXT_PRIMARY, true)
        statScoreText = label("--", 18f, OK_GREEN, true)
        row2.addView(statCard("Avg / Range", statAvgText), weightParams(1f, dp(8)))
        row2.addView(statCard("Flow Score", statScoreText), weightParams(1f))
        wrap.addView(row2, matchWrap(bottom = dp(10)))

        brGraph = SignalGraphView(this, ACCENT)
        plethGraph = SignalGraphView(this, OK_GREEN)
        wrap.addView(graphCard("Breathing Rate Trend", brGraph), matchWrap(bottom = dp(8)))
        wrap.addView(graphCard("Plethysmograph Wave", plethGraph), matchWrap(bottom = dp(10)))

        val summaryCard = card().apply {
            addView(label("SESSION SUMMARY", 11f, TEXT_MUTED, true))
            summaryText = label("Complete a focus block to see your summary.", 13f, TEXT_PRIMARY, false)
            addView(summaryText, matchWrap(top = dp(4), bottom = dp(10)))
            addView(label("RECENT SESSIONS", 11f, TEXT_MUTED, true))
            historyText = label("No completed sessions yet.", 12f, TEXT_MUTED, false)
            addView(historyText, matchWrap(top = dp(4)))
        }
        wrap.addView(summaryCard, matchWrap())

        return wrap
    }

    private fun configureSdk() {
        sdk.config.apiKey = activeApiKey
        sdk.config.imageOutputEnabled = false
        sdk.useCamera(CameraSelection.Front)
        sdk.config.requestedMetrics = if (cardioCheck.isChecked) {
            SmartSpectraConfig.breathingMetrics + SmartSpectraConfig.cardioMetrics
        } else {
            SmartSpectraConfig.breathingMetrics
        }
    }

    private fun bindSdk() {
        sdk.processingStatus.observe(this) { status ->
            statusPill.text = status?.name ?: "IDLE"
            when (status) {
                ProcessingStatus.RUNNING -> {
                    startStopButton.text = "Stop Block"
                    startStopButton.isEnabled = true
                }
                ProcessingStatus.STARTING -> {
                    startStopButton.text = "Starting..."
                    startStopButton.isEnabled = false
                }
                ProcessingStatus.STOPPING -> {
                    startStopButton.text = "Stopping..."
                    startStopButton.isEnabled = false
                }
                ProcessingStatus.ERROR -> {
                    sessionActive = false
                    stopLoops()
                    stopRingAnimation()
                    startStopButton.text = "Start Focus Block"
                    startStopButton.isEnabled = true
                }
                else -> {
                    if (!sessionActive) {
                        startStopButton.text = "Start Focus Block"
                        startStopButton.isEnabled = true
                    }
                }
            }
        }

        sdk.validationStatus.observe(this) { status ->
            val codeName = status?.code?.name?.replace('_', ' ') ?: "Ready"
            validationText.text = codeName
            validationText.setTextColor(
                when {
                    codeName.contains("OK", true) -> OK_GREEN
                    codeName.contains("TUNING", true) -> WARN_AMBER
                    else -> ERR_RED
                },
            )
        }

        sdk.error.observe(this) { error ->
            if (error != null) {
                showError(error.message ?: "SmartSpectra error")
                if (sessionActive) {
                    finishSession(completed = false, reason = "Error")
                }
            }
        }

        sdk.metrics.observe(this) { metrics ->
            if (metrics == null) return@observe
            if (metrics.hasBreathing()) {
                metrics.breathing.rateList.forEach { sample ->
                    if (sample.timestamp > latestBrTs && sample.value.isFinite()) {
                        latestBrTs = sample.timestamp
                        sessionBrValues.add(sample.value)
                        brGraph.appendValue(sample.value)
                    }
                }
                metrics.breathing.upperTraceList.forEach { sample ->
                    if (sample.timestamp > latestChestTs && sample.value.isFinite()) {
                        latestChestTs = sample.timestamp
                        plethGraph.appendValue(sample.value)
                    }
                }
            }
            if (metrics.hasCardio()) {
                metrics.cardio.pulseRateList
                    .lastOrNull { it.timestamp > 0 && it.value.isFinite() }
                    ?.value
                    ?.let { latestHr = it }
            }
            updateMetricsUi()
        }
    }

    private fun toggleSession() {
        if (sessionActive) {
            finishSession(completed = false, reason = "Stopped")
        } else {
            requestCameraAndStart()
        }
    }

    private fun requestCameraAndStart() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            beginSdkSession()
        } else {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    private fun beginSdkSession() {
        hideError()
        resetSessionData()
        configureSdk()
        cardioCheck.isEnabled = false
        setDurationButtonsEnabled(false)
        setStateBadge("Calibrating", TEXT_MUTED, "Keep face and upper chest steady in bright light.")

        lifecycleScope.launch {
            runCatching { sdk.start() }
                .onSuccess {
                    sessionActive = true
                    endElapsedMs = SystemClock.elapsedRealtime() + selectedDurationSec * 1000L
                    inhalePhase = true
                    ringPhaseText.text = "INHALE"
                    startRingAnimation()
                    handler.post(tickRunnable)
                    handler.postDelayed(pacerRunnable, 4000L)
                }
                .onFailure { err ->
                    sessionActive = false
                    cardioCheck.isEnabled = true
                    setDurationButtonsEnabled(true)
                    showError(err.message ?: "Failed to start SmartSpectra.")
                }
        }
    }

    private fun finishSession(completed: Boolean, reason: String) {
        if (isStopping) return
        isStopping = true
        sessionActive = false
        stopLoops()
        stopRingAnimation()
        ringPhaseText.text = if (completed) "DONE" else reason.uppercase()
        cardioCheck.isEnabled = true
        setDurationButtonsEnabled(true)

        lifecycleScope.launch {
            runCatching { sdk.stop() }
            isStopping = false
        }

        if (sessionBrValues.isNotEmpty()) {
            val stats = computeStats()
            summaryText.text =
                "$reason · ${stats.samples} samples · Avg ${stats.avg.roundToInt()} BR/m (${stats.min.roundToInt()}-${stats.max.roundToInt()}) · Flow Score ${stats.score}%"
            if (completed) {
                val durLabel = if (selectedDurationSec >= 60) "${selectedDurationSec / 60}m" else "${selectedDurationSec}s"
                saveHistory("$durLabel · Avg ${stats.avg.roundToInt()} BR/m · Flow ${stats.score}%")
            }
        } else {
            summaryText.text = "$reason · No breathing samples recorded."
        }
        startStopButton.text = "Start Focus Block"
        startStopButton.isEnabled = true
    }

    private fun updateMetricsUi() {
        latestHr?.let { statHrText.text = "${it.roundToInt()} BPM" }
        if (sessionBrValues.isEmpty()) return
        val stats = computeStats()
        val brRounded = stats.latest.roundToInt()
        statBrText.text = "$brRounded BR/m"
        ringBrText.text = "$brRounded"
        statAvgText.text = "${stats.avg.roundToInt()} (${stats.min.roundToInt()}-${stats.max.roundToInt()})"
        statScoreText.text = "${stats.score}%"

        when {
            stats.latest <= 16f -> setStateBadge("Deep Flow", OK_GREEN, "Calm cadence. Stay locked in.")
            stats.latest <= 20f -> setStateBadge("Steady", TEXT_PRIMARY, "Breathing pace looks balanced.")
            else -> setStateBadge("Elevated Load", WARN_AMBER, "Follow the ring: 4s inhale, 4s exhale.")
        }
    }

    private fun resetSessionData() {
        sessionBrValues.clear()
        latestHr = null
        latestChestTs = Long.MIN_VALUE
        latestBrTs = Long.MIN_VALUE
        plethGraph.reset()
        brGraph.reset()
        ringBrText.text = "--"
        statBrText.text = "-- BR/m"
        statHrText.text = "-- BPM"
        statAvgText.text = "--"
        statScoreText.text = "--"
        timerText.text = formatTime(selectedDurationSec)
    }

    private fun computeStats(): SessionStats {
        var sum = 0f
        var minVal = Float.POSITIVE_INFINITY
        var maxVal = Float.NEGATIVE_INFINITY
        var calm = 0
        for (v in sessionBrValues) {
            sum += v
            minVal = min(minVal, v)
            maxVal = max(maxVal, v)
            if (v <= 18f) calm++
        }
        return SessionStats(
            samples = sessionBrValues.size,
            avg = sum / sessionBrValues.size,
            min = minVal,
            max = maxVal,
            latest = sessionBrValues.last(),
            score = ((calm.toFloat() / sessionBrValues.size) * 100f).roundToInt(),
        )
    }

    private fun startRingAnimation() {
        stopRingAnimation()
        val scaleX = PropertyValuesHolder.ofFloat(View.SCALE_X, 0.88f, 1.08f)
        val scaleY = PropertyValuesHolder.ofFloat(View.SCALE_Y, 0.88f, 1.08f)
        ringAnimator = ObjectAnimator.ofPropertyValuesHolder(ringContainer, scaleX, scaleY).apply {
            duration = 4000L
            repeatCount = ValueAnimator.INFINITE
            repeatMode = ValueAnimator.REVERSE
            interpolator = AccelerateDecelerateInterpolator()
            start()
        }
    }

    private fun stopRingAnimation() {
        ringAnimator?.cancel()
        ringAnimator = null
        ringContainer.scaleX = 1f
        ringContainer.scaleY = 1f
    }

    private fun stopLoops() {
        handler.removeCallbacks(tickRunnable)
        handler.removeCallbacks(pacerRunnable)
    }

    private fun selectDuration(sec: Int) {
        selectedDurationSec = sec
        timerText.text = formatTime(sec)
        updateDurationButtons()
    }

    private fun updateDurationButtons() {
        styleDurationButton(duration30Button, selectedDurationSec == 30)
        styleDurationButton(duration5mButton, selectedDurationSec == 300)
        styleDurationButton(duration25mButton, selectedDurationSec == 1500)
    }

    private fun styleDurationButton(btn: Button, active: Boolean) {
        btn.background = roundedBox(
            if (active) 0xFF0284C7.toInt() else 0xFF1A2536.toInt(),
            if (active) ACCENT else BORDER_COLOR,
            8,
        )
    }

    private fun setDurationButtonsEnabled(enabled: Boolean) {
        duration30Button.isEnabled = enabled
        duration5mButton.isEnabled = enabled
        duration25mButton.isEnabled = enabled
    }

    private fun setStateBadge(text: String, color: Int, tip: String) {
        statePill.text = text
        statePill.setTextColor(color)
        coachTipText.text = tip
        ringContainer.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.argb(36, Color.red(color), Color.green(color), Color.blue(color)))
            setStroke(dp(3), color)
        }
    }

    private fun updateContinueEnabled() {
        continueButton.isEnabled = consentCheck.isChecked && apiKeyInput.text.toString().trim().isNotEmpty()
    }

    private fun showError(msg: String) {
        errorBanner.text = msg
        errorBanner.visibility = View.VISIBLE
    }

    private fun hideError() {
        errorBanner.text = ""
        errorBanner.visibility = View.GONE
    }

    private fun saveHistory(line: String) {
        val existing = prefs.getString(PREF_HISTORY, "")
            ?.split('\n')
            ?.filter { it.isNotBlank() }
            ?: emptyList()
        val updated = (listOf(line) + existing).take(MAX_HISTORY)
        prefs.edit().putString(PREF_HISTORY, updated.joinToString("\n")).apply()
        renderHistory()
    }

    private fun renderHistory() {
        val existing = prefs.getString(PREF_HISTORY, "")
            ?.split('\n')
            ?.filter { it.isNotBlank() }
            ?: emptyList()
        historyText.text = if (existing.isEmpty()) "No completed sessions yet." else existing.joinToString("\n")
    }

    private fun formatTime(sec: Int): String {
        val m = sec / 60
        val s = sec % 60
        return "%02d:%02d".format(m, s)
    }

    private fun card(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        background = roundedBox(CARD_COLOR, BORDER_COLOR, 12)
        setPadding(dp(14), dp(12), dp(14), dp(12))
    }

    private fun statCard(title: String, valueView: TextView): LinearLayout = card().apply {
        addView(label(title.uppercase(), 10f, TEXT_MUTED, true))
        addView(valueView, matchWrap(top = dp(4)))
    }

    private fun graphCard(title: String, graph: SignalGraphView): LinearLayout = card().apply {
        addView(label(title.uppercase(), 11f, TEXT_MUTED, true))
        addView(graph, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(104)).apply { topMargin = dp(6) })
    }

    private fun pill(text: String, color: Int): TextView = label(text, 11f, color, true).apply {
        background = roundedBox(0xFF1B2638.toInt(), BORDER_COLOR, 99)
        setPadding(dp(10), dp(4), dp(10), dp(4))
    }

    private fun primaryButton(text: String): Button = Button(this).apply {
        this.text = text
        isAllCaps = false
        setTextColor(Color.WHITE)
        background = roundedBox(0xFF0284C7.toInt(), ACCENT, 10)
    }

    private fun secondaryButton(text: String): Button = Button(this).apply {
        this.text = text
        isAllCaps = false
        setTextColor(TEXT_PRIMARY)
        background = roundedBox(0xFF1A2536.toInt(), BORDER_COLOR, 8)
        setPadding(dp(12), dp(6), dp(12), dp(6))
    }

    private fun horizontalRow(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
    }

    private fun label(text: String, sizeSp: Float, color: Int, bold: Boolean): TextView = TextView(this).apply {
        this.text = text
        textSize = sizeSp
        setTextColor(color)
        if (bold) typeface = Typeface.DEFAULT_BOLD
    }

    private fun roundedBox(fill: Int, stroke: Int, radiusDp: Int): GradientDrawable = GradientDrawable().apply {
        setColor(fill)
        setStroke(dp(1), stroke)
        cornerRadius = dp(radiusDp).toFloat()
    }

    private fun matchWrap(top: Int = 0, bottom: Int = 0): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = top
            bottomMargin = bottom
        }

    private fun weightParams(weight: Float, endMargin: Int = 0): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, weight).apply {
            marginEnd = endMargin
        }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).roundToInt()

    private fun EditText.setOnTextChanged(onChange: () -> Unit) {
        addTextChangedListener(object : android.text.TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = onChange()
            override fun afterTextChanged(s: android.text.Editable?) = Unit
        })
    }

    private data class SessionStats(
        val samples: Int,
        val avg: Float,
        val min: Float,
        val max: Float,
        val latest: Float,
        val score: Int,
    )
}
