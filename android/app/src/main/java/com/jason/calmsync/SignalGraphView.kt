package com.jason.calmsync

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.view.View
import kotlin.math.max
import kotlin.math.min

class SignalGraphView(
    context: Context,
    private val lineColor: Int,
) : View(context) {
    private val samples = ArrayDeque<Float>()
    private val maxPoints = 180
    private val inset = 12f
    private val path = Path()

    private val gridPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(26, 147, 164, 188)
        strokeWidth = 1f
        style = Paint.Style.STROKE
    }

    private val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = lineColor
        strokeWidth = 4f
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }

    fun appendValue(value: Float) {
        if (!value.isFinite()) return
        samples.addLast(value)
        while (samples.size > maxPoints) {
            samples.removeFirst()
        }
        invalidate()
    }

    fun reset() {
        samples.clear()
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val drawLeft = inset
        val drawTop = inset
        val drawRight = width - inset
        val drawBottom = height - inset
        val drawWidth = drawRight - drawLeft
        val drawHeight = drawBottom - drawTop
        if (drawWidth <= 0f || drawHeight <= 0f) return

        for (i in 1..3) {
            val y = drawTop + drawHeight * (i / 4f)
            canvas.drawLine(drawLeft, y, drawRight, y, gridPaint)
        }

        val count = samples.size
        if (count < 2) return

        var minVal = Float.POSITIVE_INFINITY
        var maxVal = Float.NEGATIVE_INFINITY
        for (v in samples) {
            minVal = min(minVal, v)
            maxVal = max(maxVal, v)
        }
        val span = if (maxVal - minVal == 0f) 1f else maxVal - minVal

        path.reset()
        samples.forEachIndexed { index, value ->
            val x = drawLeft + drawWidth * index / (count - 1)
            val norm = (value - minVal) / span
            val y = drawBottom - norm * drawHeight
            if (index == 0) path.moveTo(x, y) else path.lineTo(x, y)
        }
        canvas.drawPath(path, linePaint)
    }
}
