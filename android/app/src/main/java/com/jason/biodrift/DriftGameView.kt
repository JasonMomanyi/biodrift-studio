package com.jason.biodrift

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

class DriftGameView(
    context: Context,
    private val onScoreChanged: (score: Int, mult: Int, secLeft: Int) -> Unit,
    private val onRoundFinished: (score: Int) -> Unit,
) : View(context) {

    private data class Orb(var x: Float, var y: Float, val r: Float, val vy: Float, val bad: Boolean)

    private val sagePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF1E6B56.toInt() }
    private val coralPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFFCF5C3A.toInt() }
    private val paddlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF1E1C18.toInt() }
    private val wavePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0x241E6B56
        strokeWidth = 4f
        style = Paint.Style.STROKE
    }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = 0xFF6E685D.toInt()
        textAlign = Paint.Align.CENTER
        textSize = 36f
    }
    private val paddleRect = RectF()
    private val orbs = ArrayList<Orb>()

    private var active = false
    private var mood = "Settled"
    private var score = 0
    private var streak = 0
    private var mult = 1
    private var paddleX = 0f
    private var lastFrameMs = 0L
    private var lastSpawnMs = 0L
    private var endsAtMs = 0L

    fun setMood(nextMood: String) {
        mood = nextMood
    }

    fun startRound() {
        orbs.clear()
        score = 0
        streak = 0
        mult = 1
        active = true
        paddleX = if (width > 0) width / 2f else 300f
        lastFrameMs = SystemClock.elapsedRealtime()
        lastSpawnMs = 0L
        endsAtMs = lastFrameMs + 45_000L
        onScoreChanged(score, mult, 45)
        invalidate()
    }

    fun stopRound(notify: Boolean = false) {
        if (!active && !notify) return
        val finalScore = score
        active = false
        invalidate()
        if (notify) onRoundFinished(finalScore)
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (active && (event.action == MotionEvent.ACTION_MOVE || event.action == MotionEvent.ACTION_DOWN)) {
            paddleX = event.x
            return true
        }
        return super.onTouchEvent(event)
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        canvas.drawColor(0xFFF3EDE2.toInt())
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val now = SystemClock.elapsedRealtime()
        var x = 0f
        var prevX = 0f
        var prevY = h - 140f
        while (x <= w) {
            val y = h - 140f + sin((now / 800f + x / 130f).toDouble()).toFloat() * 18f
            if (x > 0f) canvas.drawLine(prevX, prevY, x, y, wavePaint)
            prevX = x
            prevY = y
            x += 28f
        }

        if (!active) {
            canvas.drawText("Tap Play 45s Round", w / 2f, h / 2f - 12f, textPaint)
            return
        }

        val dt = min(0.05f, max(0.001f, (now - lastFrameMs) / 1000f))
        lastFrameMs = now
        val calmBonus = if (mood == "Settled") 1.25f else if (mood == "Focused") 1.05f else 0.85f
        val speedFactor = if (mood == "Restless") 1.25f else 0.92f

        val paddleW = 190f * calmBonus
        paddleX = max(paddleW / 2f, min(w - paddleW / 2f, paddleX))
        val paddleY = h - 68f
        val left = paddleX - paddleW / 2f
        val right = paddleX + paddleW / 2f

        if (now - lastSpawnMs > 720L) {
            lastSpawnMs = now
            val bad = Random.nextFloat() < 0.24f
            orbs.add(
                Orb(
                    x = 36f + Random.nextFloat() * max(1f, w - 72f),
                    y = -24f,
                    r = if (bad) 22f else 26f * calmBonus,
                    vy = (250f + Random.nextFloat() * 140f) * speedFactor,
                    bad = bad,
                ),
            )
        }

        val iter = orbs.iterator()
        while (iter.hasNext()) {
            val orb = iter.next()
            orb.y += orb.vy * dt
            canvas.drawCircle(orb.x, orb.y, orb.r, if (orb.bad) coralPaint else sagePaint)
            val hit = orb.y + orb.r >= paddleY && orb.y - orb.r <= paddleY + 24f && orb.x in left..right
            if (hit) {
                if (orb.bad) {
                    streak = 0
                    mult = 1
                    score = max(0, score - 15)
                } else {
                    streak += 1
                    mult = min(5, 1 + streak / 3 + if (mood == "Settled") 1 else 0)
                    score += 10 * mult
                }
                iter.remove()
            } else if (orb.y > h + 40f) {
                iter.remove()
            }
        }

        paddleRect.set(left, paddleY, right, paddleY + 22f)
        canvas.drawRoundRect(paddleRect, 11f, 11f, paddlePaint)

        val secLeft = max(0, ((endsAtMs - now) / 1000L).toInt())
        onScoreChanged(score, mult, secLeft)
        if (now >= endsAtMs) {
            stopRound(notify = true)
            return
        }
        postInvalidateOnAnimation()
    }
}
