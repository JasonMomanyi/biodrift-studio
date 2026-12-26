package com.jason.biodrift

import android.Manifest
import android.app.AlertDialog
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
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
import kotlin.math.roundToInt
import kotlin.math.sqrt
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private companion object {
        const val PREFS = "biodrift_prefs"
        const val KEY_BEST = "drift_best"
        const val KEY_LOG = "journal_log"
        const val KEY_SKIP_NOTICE = "skip_notice"

        val BG = 0xFFF2F7FC.toInt()
        val SHEET = 0xFFFFFFFF.toInt()
        val BORDER = 0xFFD4E2F0.toInt()
        val INK = 0xFF102A43.toInt()
        val MUTED = 0xFF556C85.toInt()
        val BLUE = 0xFF1860A8.toInt()
        val BLUE_SOFT = 0xFFE8F2FC.toInt()
        val ALERT = 0xFFB9382C.toInt()
    }

    private val hasPresageKey = BuildConfig.PRESAGE_API_KEY.isNotBlank()
    private val sdk by lazy { SmartSpectraSdk.shared }
    private val prefs by lazy { getSharedPreferences(PREFS, Context.MODE_PRIVATE) }
    private val handler = Handler(Looper.getMainLooper())

    private lateinit var studioPanel: LinearLayout
    private lateinit var driftPanel: LinearLayout
    private lateinit var bodyPanel: LinearLayout
    private lateinit var coachPanel: LinearLayout
    private lateinit var tabButtons: List<Button>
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

    private lateinit var heightInput: EditText
    private lateinit var weightInput: EditText
    private lateinit var ageInput: EditText
    private lateinit var bodyResultText: TextView

    private lateinit var coachOutput: TextView
    private lateinit var coachInput: EditText
    private lateinit var journalText: TextView

    private val brValues = ArrayList<Float>()
    private var latestHr: Float? = null
    private var latestBrTs = Long.MIN_VALUE
    private var mood = "Settled"
    private var running = false
    private var bestScore = 0
    private var lastBmr = 0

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
        if (hasPresageKey) bindPresage()
        renderJournal()
        selectTab(0)
        if (!prefs.getBoolean(KEY_SKIP_NOTICE, false)) {
            showDisclaimerDialog()
        }
    }

    override fun onPause() {
        super.onPause()
        if (running) stopSensor()
        gameView.stopRound(notify = false)
    }

    private fun showDisclaimerDialog() {
        AlertDialog.Builder(this)
            .setTitle("Health & Wellness Notice")
            .setMessage(
                "BioDrift is not a medical device and does not diagnose, treat, or prevent any disease. " +
                    "Camera, breathing, and body calculations are wellness estimates only. " +
                    "Always seek a qualified doctor for medical concerns.",
            )
            .setPositiveButton("I Understand") { d, _ -> d.dismiss() }
            .setNeutralButton("Don't show again") { d, _ ->
                prefs.edit().putBoolean(KEY_SKIP_NOTICE, true).apply()
                d.dismiss()
            }
            .setCancelable(false)
            .show()
    }

    private fun showHelpDialog() {
        AlertDialog.Builder(this)
            .setTitle("How to Use BioDrift")
            .setMessage(
                "1. Studio: Sit in bright light facing the camera. Breathing metrics adapt the reading spacing.\n\n" +
                    "2. Pulse Drift: Slide your finger to catch blue orbs and avoid red spikes. Calm breathing widens your paddle.\n\n" +
                    "3. Body Lab: Enter height, weight, and age to calculate BMR, BMI, TDEE, water target, and heart-rate zones.\n\n" +
                    "4. Coach: Ask offline wellness questions and review your saved After-Activity Reports.",
            )
            .setPositiveButton("Got it", null)
            .show()
    }

    private fun showReportDialog(title: String, body: String) {
        appendJournal("$title · ${body.replace('\n', ' ').take(90)}")
        AlertDialog.Builder(this)
            .setTitle("After-Activity Report: $title")
            .setMessage("$body\n\nWellness estimate only — consult a doctor for medical advice.")
            .setPositiveButton("Done", null)
            .show()
    }

    private fun buildUi() {
        val root = FrameLayout(this).apply { setBackgroundColor(BG) }
        val scroll = ScrollView(this).apply { isFillViewport = true }
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(12), dp(16), dp(20))
        }
        scroll.addView(content)
        root.addView(scroll)

        val head = row()
        val titleCol = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        titleCol.addView(label("BioDrift", 22f, INK, true))
        titleCol.addView(label("Adaptive wellness studio", 12f, MUTED, false))
        head.addView(titleCol, weight(1f))
        moodChip = chip("Settled", BLUE, BLUE_SOFT)
        head.addView(moodChip, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            marginEnd = dp(8)
        })
        val helpBtn = Button(this).apply {
            text = "?"
            setTextColor(BLUE)
            background = box(SHEET, BORDER, 99)
            setOnClickListener { showHelpDialog() }
        }
        head.addView(helpBtn, LinearLayout.LayoutParams(dp(40), dp(40)))
        content.addView(head, matchWrap(bottom = dp(10)))

        val tabs = row().apply {
            background = box(0xFFE2EDF8.toInt(), BORDER, 99)
            setPadding(dp(4), dp(4), dp(4), dp(4))
        }
        tabButtons = listOf(
            tabButton("Studio") { selectTab(0) },
            tabButton("Drift") { selectTab(1) },
            tabButton("Body") { selectTab(2) },
            tabButton("Coach") { selectTab(3) },
        )
        tabButtons.forEach { tabs.addView(it, weight(1f)) }
        content.addView(tabs, matchWrap(bottom = dp(12)))

        studioPanel = buildStudio()
        driftPanel = buildDrift()
        bodyPanel = buildBody()
        coachPanel = buildCoach()
        content.addView(studioPanel, matchWrap())
        content.addView(driftPanel, matchWrap())
        content.addView(bodyPanel, matchWrap())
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
                top.addView(chip(if (hasPresageKey) "Presage Ready" else "Local Play Ready", BLUE, BLUE_SOFT))
                top.addView(View(this@MainActivity), weight(1f))
                sensorStatus = label("Standby", 12f, MUTED, false)
                top.addView(sensorStatus)
                addView(top, matchWrap(bottom = dp(10)))

                addView(label("Steady your breath and let the page breathe with you.", 18f, INK, true))
                readingCopy = label(
                    "As camera sensing tracks your cadence, spacing adapts smoothly to help you stay balanced.",
                    13f,
                    MUTED,
                    false,
                )
                addView(readingCopy, matchWrap(top = dp(6), bottom = dp(12)))

                val stats = row()
                cadenceVal = mono("--")
                pulseVal = mono("--")
                steadyVal = mono("--")
                stats.addView(stat("CADENCE", cadenceVal), weight(1f))
                stats.addView(stat("PULSE", pulseVal), weight(1f))
                stats.addView(stat("STEADY", steadyVal), weight(1f))
                addView(stats, matchWrap(bottom = dp(12)))

                previewView = PreviewView(this@MainActivity).apply {
                    setBackgroundColor(0xFFE9F1FA.toInt())
                    scaleType = PreviewView.ScaleType.FILL_CENTER
                    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
                }
                if (hasPresageKey) sdk.config.previewSurfaceProvider = previewView.surfaceProvider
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
                top.addView(label("Pulse Drift", 18f, INK, true), weight(1f))
                gameHudText = mono("SCORE 0 · x1 · 45s", 12f)
                top.addView(gameHudText)
                addView(top, matchWrap(bottom = dp(10)))

                gameView = DriftGameView(
                    context = this@MainActivity,
                    onScoreChanged = { sc, mult, left ->
                        gameHudText.text = "SCORE $sc · x$mult · ${left}s"
                    },
                    onRoundFinished = { finalScore ->
                        if (finalScore > bestScore) {
                            bestScore = finalScore
                            prefs.edit().putInt(KEY_BEST, bestScore).apply()
                        }
                        gameStartBtn.isEnabled = true
                        gameStartBtn.text = "Play Again (Best $bestScore)"
                        showReportDialog(
                            "Pulse Drift",
                            "Score: $finalScore\nBest Score: $bestScore\nBreath State: $mood",
                        )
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

    private fun buildBody(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        addView(
            sheet().apply {
                addView(label("Body Lab · BMR & BMI", 18f, INK, true))
                heightInput = numericField("Height (cm)", "172")
                weightInput = numericField("Weight (kg)", "68")
                ageInput = numericField("Age (years)", "23")
                addView(label("Height (cm)", 12f, MUTED, true), matchWrap(top = dp(10)))
                addView(heightInput, matchWrap(top = dp(4)))
                addView(label("Weight (kg)", 12f, MUTED, true), matchWrap(top = dp(8)))
                addView(weightInput, matchWrap(top = dp(4)))
                addView(label("Age (years)", 12f, MUTED, true), matchWrap(top = dp(8)))
                addView(ageInput, matchWrap(top = dp(4), bottom = dp(10)))

                addView(primaryButton("Calculate & Report") {
                    val h = heightInput.text.toString().toFloatOrNull() ?: 172f
                    val w = weightInput.text.toString().toFloatOrNull() ?: 68f
                    val age = ageInput.text.toString().toIntOrNull() ?: 23
                    val bmr = (10f * w + 6.25f * h - 5f * age + 5f).roundToInt()
                    lastBmr = bmr
                    val tdee = (bmr * 1.55f).roundToInt()
                    val hm = h / 100f
                    val bmi = w / (hm * hm)
                    val water = "%.1f".format(w * 0.035f)
                    val maxHr = max(120, 220 - age)
                    val z2Low = (maxHr * 0.6f).roundToInt()
                    val z2High = (maxHr * 0.7f).roundToInt()
                    val summary = "BMR: $bmr kcal/day\nTDEE (Moderate): $tdee kcal/day\nBMI: ${"%.1f".format(bmi)}\nWater Target: $water L/day\nFat-Burn HR Zone: $z2Low–$z2High bpm"
                    bodyResultText.text = summary
                    showReportDialog("Body Lab", summary)
                }, matchWrap(bottom = dp(10)))

                bodyResultText = label("Enter height, weight, and age to calculate.", 13f, INK, false).apply {
                    background = box(BLUE_SOFT, BORDER, 10)
                    setPadding(dp(12), dp(12), dp(12), dp(12))
                }
                addView(bodyResultText, matchWrap())
            },
            matchWrap(),
        )
    }

    private fun buildCoach(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        addView(
            sheet().apply {
                addView(label("Offline Coach", 18f, INK, true))
                coachOutput = label(
                    "Ask about BMR, breathing, eye rest, skin care, or Pulse Drift. Works offline on your phone.",
                    13f,
                    INK,
                    false,
                ).apply {
                    background = box(BLUE_SOFT, BORDER, 10)
                    setPadding(dp(12), dp(12), dp(12), dp(12))
                }
                addView(coachOutput, matchWrap(top = dp(10), bottom = dp(10)))

                val askRow = row()
                coachInput = EditText(this@MainActivity).apply {
                    hint = "Ask BioDrift..."
                    setTextColor(INK)
                    setHintTextColor(MUTED)
                    background = box(0xFFF8FBFE.toInt(), BORDER, 8)
                    setPadding(dp(10), dp(8), dp(10), dp(8))
                }
                askRow.addView(coachInput, weight(1f, dp(8)))
                askRow.addView(primaryButton("Ask") {
                    val q = coachInput.text.toString().trim().lowercase()
                    coachInput.setText("")
                    coachOutput.text = when {
                        q.contains("bmr") || q.contains("fat") ->
                            if (lastBmr > 0) "Your BMR is $lastBmr kcal/day. Gentle calorie deficit, sleep, lower sodium, and steady cardio support healthy fat reduction."
                            else "Open the Body tab first to calculate your BMR and BMI."
                        q.contains("eye") || q.contains("skin") ->
                            "Follow the 20-20-20 eye rest rule, stay hydrated, wear daily SPF, and consult a doctor for persistent irritation."
                        else ->
                            "Breath state: $mood · Best Drift score: $bestScore. Keep exhales slow and steady."
                    }
                })
                addView(askRow, matchWrap(bottom = dp(14)))

                addView(label("After-Activity Reports", 16f, INK, true))
                journalText = label("No reports yet.", 12f, MUTED, false)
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
            sensorStatus.text = "Offline mode"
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
            showReportDialog("Studio Session", "Avg Cadence: ${avg.roundToInt()} BR/m\nMood State: $mood")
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
        mood = if (avg <= 15.5f) "Settled" else if (avg <= 19.5f) "Focused" else "Restless"
        gameView.setMood(mood)
        moodChip.text = mood
        moodChip.setTextColor(if (mood == "Restless") ALERT else BLUE)
    }

    private fun selectTab(idx: Int) {
        studioPanel.visibility = if (idx == 0) View.VISIBLE else View.GONE
        driftPanel.visibility = if (idx == 1) View.VISIBLE else View.GONE
        bodyPanel.visibility = if (idx == 2) View.VISIBLE else View.GONE
        coachPanel.visibility = if (idx == 3) View.VISIBLE else View.GONE
        tabButtons.forEachIndexed { i, btn ->
            val active = i == idx
            btn.setTextColor(if (active) SHEET else MUTED)
            btn.background = if (active) box(BLUE, BLUE, 99) else null
        }
        if (idx == 1) handler.post { gameView.invalidate() }
    }

    private fun appendJournal(line: String) {
        val items = prefs.getString(KEY_LOG, "")?.split('\n')?.filter { it.isNotBlank() } ?: emptyList()
        prefs.edit().putString(KEY_LOG, (listOf(line) + items).take(10).joinToString("\n")).apply()
        renderJournal()
    }

    private fun renderJournal() {
        val items = prefs.getString(KEY_LOG, "")?.split('\n')?.filter { it.isNotBlank() } ?: emptyList()
        journalText.text = if (items.isEmpty()) "No reports yet." else items.joinToString("\n")
    }

    private fun numericField(hintText: String, initial: String): EditText = EditText(this).apply {
        hint = hintText
        setText(initial)
        setTextColor(INK)
        setHintTextColor(MUTED)
        inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
        background = box(0xFFF8FBFE.toInt(), BORDER, 8)
        setPadding(dp(10), dp(8), dp(10), dp(8))
    }

    private fun sheet(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        background = box(SHEET, BORDER, 16)
        setPadding(dp(16), dp(16), dp(16), dp(16))
    }

    private fun stat(label: String, valView: TextView): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        addView(label(label, 10f, MUTED, true))
        addView(valView)
    }

    private fun tabButton(label: String, onClick: () -> Unit): Button = Button(this).apply {
        text = label
        isAllCaps = false
        textSize = 12f
        setOnClickListener { onClick() }
    }

    private fun primaryButton(label: String, onClick: () -> Unit): Button = Button(this).apply {
        text = label
        isAllCaps = false
        setTextColor(SHEET)
        background = box(BLUE, BLUE, 10)
        setOnClickListener { onClick() }
    }

    private fun chip(text: String, fg: Int, bg: Int): TextView = label(text, 11f, fg, true).apply {
        background = box(bg, BORDER, 99)
        setPadding(dp(10), dp(4), dp(10), dp(4))
    }

    private fun label(text: String, sizeSp: Float, color: Int, bold: Boolean): TextView = TextView(this).apply {
        this.text = text
        textSize = sizeSp
        setTextColor(color)
        if (bold) typeface = Typeface.DEFAULT_BOLD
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
