package com.jason.biodrift

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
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
import com.presagetech.smartspectra.SmartSpectraConfig
import com.presagetech.smartspectra.SmartSpectraSdk
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private companion object {
        const val PREFS = "biodrift_prefs"
        const val KEY_BEST = "drift_best"
        const val KEY_LOG = "journal_log"

        val PAPER = 0xFFF6F2EB.toInt()
        val SHEET = 0xFFFFFDF9.toInt()
        val SAND = 0xFFDFD8CB.toInt()
        val INK = 0xFF1E1C18.toInt()
        val MUTED = 0xFF6E685D.toInt()
        val SAGE = 0xFF1E6B56.toInt()
        val CORAL = 0xFFCF5C3A.toInt()
        val SAGE_SOFT = 0xFFE6F2EE.toInt()
    }

    private val hasPresageKey = BuildConfig.PRESAGE_API_KEY.isNotBlank()
    private val sdk by lazy { SmartSpectraSdk.shared }
    private val prefs by lazy { getSharedPreferences(PREFS, Context.MODE_PRIVATE) }
    private val handler = Handler(Looper.getMainLooper())

    private lateinit var studioPanel: LinearLayout
    private lateinit var driftPanel: LinearLayout
    private lateinit var coachPanel: LinearLayout
    private lateinit var tabStudioBtn: Button
    private lateinit var tabDriftBtn: Button
    private lateinit var tabCoachBtn: Button
    private lateinit var engineChip: TextView
    private lateinit var moodChip: TextView
    private lateinit var readingCopy: TextView
    private lateinit var cadenceVal: TextView
    private lateinit var pulseVal: TextView
    private lateinit var steadyVal: TextView
    private lateinit var sensorStatus: TextView
    private lateinit var previewView: PreviewView
    private lateinit var startStopBtn: Button

    private lateinit var gameView: DriftGameView
    private lateinit var gameHudText: TextView
    private lateinit var gameStartBtn: Button

    private lateinit var coachOutput: TextView
    private lateinit var coachInput: EditText
    private lateinit var journalText: TextView

    private val brValues = ArrayList<Float>()
    private var latestHr: Float? = null
    private var latestBrTs = Long.MIN_VALUE
    private var mood = "Settled"
    private var running = false
    private var bestScore = 0

    private val cameraLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) startPresage() else sensorStatus.text = "Camera denied"
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        bestScore = prefs.getInt(KEY_BEST, 0)
        buildUi()
        if (hasPresageKey) {
            bindPresage()
        }
        renderJournal()
        selectTab(0)
    }

    override fun onPause() {
        super.onPause()
        if (running) stopSensor()
        gameView.stopRound(notify = false)
    }

    private fun buildUi() {
        val root = FrameLayout(this).apply { setBackgroundColor(PAPER) }
        val scroll = ScrollView(this).apply { isFillViewport = true }
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(12), dp(16), dp(20))
        }
        scroll.addView(content)
        root.addView(scroll)

        val head = row()
        val titleCol = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        titleCol.addView(serif("BioDrift", 24f, INK))
        titleCol.addView(sans("Bio-adaptive studio & calm game", 12f, MUTED))
        head.addView(titleCol, weight(1f))
        moodChip = chip("Settled", SAGE, SAGE_SOFT)
        head.addView(moodChip)
        content.addView(head, matchWrap(bottom = dp(10)))

        val tabs = row().apply {
            background = box(0xFFECE6DA.toInt(), SAND, 99)
            setPadding(dp(4), dp(4), dp(4), dp(4))
        }
        tabStudioBtn = tabButton("Studio") { selectTab(0) }
        tabDriftBtn = tabButton("Pulse Drift") { selectTab(1) }
        tabCoachBtn = tabButton("Coach") { selectTab(2) }
        tabs.addView(tabStudioBtn, weight(1f))
        tabs.addView(tabDriftBtn, weight(1f))
        tabs.addView(tabCoachBtn, weight(1f))
        content.addView(tabs, matchWrap(bottom = dp(12)))

        studioPanel = buildStudio()
        driftPanel = buildDrift()
        coachPanel = buildCoach()
        content.addView(studioPanel, matchWrap())
        content.addView(driftPanel, matchWrap())
        content.addView(coachPanel, matchWrap())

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

    private fun buildStudio(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL

        addView(
            sheet().apply {
                val top = row()
                engineChip = chip(if (hasPresageKey) "Presage Ready" else "Local Play Ready", SAGE, SAGE_SOFT)
                top.addView(engineChip)
                top.addView(View(this@MainActivity), weight(1f))
                sensorStatus = sans("Standby", 12f, MUTED)
                top.addView(sensorStatus)
                addView(top, matchWrap(bottom = dp(10)))

                addView(serif("Let your eyes settle into the line ahead.", 20f, INK))
                readingCopy = sans(
                    "As sensing tracks your cadence, line spacing and warmth shift gently to help you stay balanced.",
                    14f,
                    MUTED,
                ).apply { setLineSpacing(dp(4).toFloat(), 1f) }
                addView(readingCopy, matchWrap(top = dp(8), bottom = dp(14)))

                val stats = row()
                cadenceVal = mono("--")
                pulseVal = mono("--")
                steadyVal = mono("--")
                stats.addView(stat("CADENCE", cadenceVal), weight(1f))
                stats.addView(stat("PULSE", pulseVal), weight(1f))
                stats.addView(stat("STEADY", steadyVal), weight(1f))
                addView(stats, matchWrap(bottom = dp(12)))

                previewView = PreviewView(this@MainActivity).apply {
                    setBackgroundColor(0xFFEBE4D7.toInt())
                    scaleType = PreviewView.ScaleType.FILL_CENTER
                    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
                }
                if (hasPresageKey) {
                    sdk.config.previewSurfaceProvider = previewView.surfaceProvider
                }
                addView(previewView, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(220)).apply {
                    bottomMargin = dp(12)
                })

                startStopBtn = primaryButton("Start Live Studio") {
                    if (running) stopSensor() else requestStart()
                }
                addView(startStopBtn, matchWrap())
            },
            matchWrap(),
        )
    }

    private fun buildDrift(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        addView(
            sheet().apply {
                val top = row()
                top.addView(serif("Pulse Drift", 20f, INK), weight(1f))
                gameHudText = mono("SCORE 0  ·  x1  ·  45s", 12f)
                top.addView(gameHudText)
                addView(top, matchWrap(bottom = dp(10)))

                gameView = DriftGameView(
                    context = this@MainActivity,
                    onScoreChanged = { sc, mult, left ->
                        gameHudText.text = "SCORE $sc  ·  x$mult  ·  ${left}s"
                    },
                    onRoundFinished = { finalScore ->
                        if (finalScore > bestScore) {
                            bestScore = finalScore
                            prefs.edit().putInt(KEY_BEST, bestScore).apply()
                        }
                        appendJournal("Pulse Drift · Score $finalScore (Best $bestScore) · $mood")
                        gameStartBtn.isEnabled = true
                        gameStartBtn.text = "Play Again (Best $bestScore)"
                    },
                )
                addView(gameView, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(360)).apply {
                    bottomMargin = dp(10)
                })

                gameStartBtn = primaryButton("Play 45s Round") {
                    gameView.setMood(mood)
                    gameView.startRound()
                    gameStartBtn.isEnabled = false
                    gameStartBtn.text = "Playing..."
                }
                addView(gameStartBtn, matchWrap())
            },
            matchWrap(),
        )
    }

    private fun buildCoach(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        addView(
            sheet().apply {
                addView(serif("Offline Coach", 20f, INK))
                coachOutput = sans(
                    "Ask about your cadence, calm resets, or Pulse Drift strategy. Runs 100% offline on your device.",
                    13f,
                    INK,
                ).apply {
                    background = box(0xFFF4EFE6.toInt(), SAND, 10)
                    setPadding(dp(12), dp(12), dp(12), dp(12))
                }
                addView(coachOutput, matchWrap(top = dp(10), bottom = dp(10)))

                val askRow = row()
                coachInput = EditText(this@MainActivity).apply {
                    hint = "Ask BioDrift..."
                    setTextColor(INK)
                    setHintTextColor(MUTED)
                    background = box(0xFFFBF8F3.toInt(), SAND, 8)
                    setPadding(dp(10), dp(8), dp(10), dp(8))
                }
                askRow.addView(coachInput, weight(1f, dp(8)))
                askRow.addView(primaryButton("Ask") {
                    val q = coachInput.text.toString().trim()
                    coachInput.setText("")
                    coachOutput.text = localCoachReply(q)
                })
                addView(askRow, matchWrap(bottom = dp(14)))

                addView(serif("Session Journal", 17f, INK))
                journalText = sans("No sessions logged yet.", 13f, MUTED)
                addView(journalText, matchWrap(top = dp(6)))
            },
            matchWrap(),
        )
    }

    private fun bindPresage() {
        sdk.config.apiKey = BuildConfig.PRESAGE_API_KEY
        sdk.config.imageOutputEnabled = false
        sdk.useCamera(CameraSelection.Front)
        sdk.config.requestedMetrics = SmartSpectraConfig.breathingMetrics + SmartSpectraConfig.cardioMetrics

        sdk.metrics.observe(this) { m ->
            if (m == null) return@observe
            if (m.hasBreathing()) {
                m.breathing.rateList.forEach { s ->
                    if (s.timestamp > latestBrTs && s.value.isFinite()) {
                        latestBrTs = s.timestamp
                        brValues.add(s.value)
                    }
                }
            }
            if (m.hasCardio()) {
                m.cardio.pulseRateList.lastOrNull { it.timestamp > 0 && it.value.isFinite() }?.value?.let {
                    latestHr = it
                }
            }
            updateLiveUi()
        }

        sdk.error.observe(this) { err ->
            if (err != null) {
                sensorStatus.text = err.message ?: "Error"
                if (running) stopSensor()
            }
        }
    }

    private fun requestStart() {
        if (!hasPresageKey) {
            sensorStatus.text = "Offline mode active"
            coachOutput.text = "Add PRESAGE_API_KEY in local.properties to enable live SmartSpectra sensing. Pulse Drift and Offline Coach are ready now."
            selectTab(1)
            return
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            startPresage()
        } else {
            cameraLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    private fun startPresage() {
        brValues.clear()
        latestHr = null
        latestBrTs = Long.MIN_VALUE
        running = true
        startStopBtn.text = "Stop Studio"
        sensorStatus.text = "Starting..."
        lifecycleScope.launch {
            runCatching { sdk.start() }
                .onSuccess { sensorStatus.text = "Live rPPG" }
                .onFailure {
                    running = false
                    startStopBtn.text = "Start Live Studio"
                    sensorStatus.text = it.message ?: "Unavailable"
                }
        }
    }

    private fun stopSensor() {
        running = false
        startStopBtn.text = "Start Live Studio"
        sensorStatus.text = "Standby"
        lifecycleScope.launch { runCatching { sdk.stop() } }
        if (brValues.isNotEmpty()) {
            val avg = brValues.average().toFloat()
            appendJournal("Studio · Avg ${avg.roundToInt()} BR/m · $mood")
        }
    }

    private fun updateLiveUi() {
        latestHr?.let { pulseVal.text = "${it.roundToInt()}" }
        if (brValues.isEmpty()) return
        val recent = brValues.takeLast(18)
        val avg = recent.average().toFloat()
        var sq = 0f
        for (v in recent) sq += (v - avg) * (v - avg)
        val std = sqrt(sq / recent.size)
        val steady = (98f - std * 6f - max(0f, avg - 17f) * 2.5f).roundToInt().coerceIn(35, 99)

        cadenceVal.text = "${brValues.last().roundToInt()}"
        steadyVal.text = "$steady"
        mood = when {
            avg <= 15.5f -> "Settled"
            avg <= 19.5f -> "Focused"
            else -> "Restless"
        }
        gameView.setMood(mood)
        moodChip.text = mood
        val chipColor = if (mood == "Restless") CORAL else SAGE
        moodChip.setTextColor(chipColor)
        readingCopy.setLineSpacing(dp(if (mood == "Restless") 9 else 4).toFloat(), 1f)
    }

    private fun localCoachReply(query: String): String {
        val q = query.lowercase()
        if (q.contains("game") || q.contains("score")) {
            return "Best Pulse Drift score is $bestScore. Keep breathing calm so the collector widens and awards bonus multipliers."
        }
        if (q.contains("reset") || q.contains("calm")) {
            return "Drop your shoulders, inhale softly for 4 seconds, pause 1 second, and exhale slowly for 6 seconds. Repeat 8 times."
        }
        if (brValues.isNotEmpty()) {
            val avg = brValues.average()
            return "Current average is ${"%.1f".format(avg)} breaths/min ($mood). ${if (avg <= 16) "Great pace for focused work." else "Try extending your exhale to settle lower."}"
        }
        return "Play a 45-second Pulse Drift round or run Live Studio when configured with Presage SmartSpectra. All coaching stays offline on this device."
    }

    private fun selectTab(idx: Int) {
        studioPanel.visibility = if (idx == 0) View.VISIBLE else View.GONE
        driftPanel.visibility = if (idx == 1) View.VISIBLE else View.GONE
        coachPanel.visibility = if (idx == 2) View.VISIBLE else View.GONE
        styleTab(tabStudioBtn, idx == 0)
        styleTab(tabDriftBtn, idx == 1)
        styleTab(tabCoachBtn, idx == 2)
        if (idx == 1) handler.post { gameView.invalidate() }
    }

    private fun appendJournal(line: String) {
        val items = prefs.getString(KEY_LOG, "")?.split('\n')?.filter { it.isNotBlank() } ?: emptyList()
        val updated = (listOf(line) + items).take(8)
        prefs.edit().putString(KEY_LOG, updated.joinToString("\n")).apply()
        renderJournal()
    }

    private fun renderJournal() {
        val items = prefs.getString(KEY_LOG, "")?.split('\n')?.filter { it.isNotBlank() } ?: emptyList()
        journalText.text = if (items.isEmpty()) "No sessions logged yet." else items.joinToString("\n")
    }

    private fun sheet(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        background = box(SHEET, SAND, 16)
        setPadding(dp(16), dp(16), dp(16), dp(16))
    }

    private fun stat(label: String, valView: TextView): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        addView(sans(label, 10f, MUTED))
        addView(valView)
    }

    private fun tabButton(label: String, onClick: () -> Unit): Button = Button(this).apply {
        text = label
        isAllCaps = false
        textSize = 13f
        setOnClickListener { onClick() }
    }

    private fun styleTab(btn: Button, active: Boolean) {
        btn.setTextColor(if (active) INK else MUTED)
        btn.background = if (active) box(SHEET, SAND, 99) else null
    }

    private fun primaryButton(label: String, onClick: () -> Unit): Button = Button(this).apply {
        text = label
        isAllCaps = false
        setTextColor(SHEET)
        background = box(SAGE, SAGE, 10)
        setOnClickListener { onClick() }
    }

    private fun chip(text: String, fg: Int, bg: Int): TextView = sans(text, 11f, fg).apply {
        typeface = Typeface.DEFAULT_BOLD
        background = box(bg, SAND, 99)
        setPadding(dp(10), dp(4), dp(10), dp(4))
    }

    private fun serif(text: String, sizeSp: Float, color: Int): TextView = TextView(this).apply {
        this.text = text
        textSize = sizeSp
        setTextColor(color)
        typeface = Typeface.create(Typeface.SERIF, Typeface.BOLD)
    }

    private fun sans(text: String, sizeSp: Float, color: Int): TextView = TextView(this).apply {
        this.text = text
        textSize = sizeSp
        setTextColor(color)
    }

    private fun mono(text: String, sizeSp: Float = 22f): TextView = TextView(this).apply {
        this.text = text
        textSize = sizeSp
        setTextColor(INK)
        typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
    }

    private fun row(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
    }

    private fun box(fill: Int, stroke: Int, radiusDp: Int): GradientDrawable = GradientDrawable().apply {
        setColor(fill)
        setStroke(dp(1), stroke)
        cornerRadius = dp(radiusDp).toFloat()
    }

    private fun matchWrap(top: Int = 0, bottom: Int = 0): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = top
            bottomMargin = bottom
        }

    private fun weight(w: Float, end: Int = 0): LinearLayout.LayoutParams =
        LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, w).apply { marginEnd = end }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).roundToInt()
}
