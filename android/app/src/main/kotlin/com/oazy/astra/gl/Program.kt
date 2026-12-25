package com.oazy.astra.gl

import android.content.res.AssetManager
import android.opengl.GLES30.*
import com.oazy.astra.core.M3
import com.oazy.astra.core.V3

/** A linked shader pair from assets/shaders, with its uniforms looked up by name */
class Program(assets: AssetManager, vert: String, frag: String) {
    private val id = glCreateProgram()
    private val locations = HashMap<String, Int>()

    init {
        fun source(name: String): String = assets.open("shaders/$name").bufferedReader().use { it.readText() }
            .replace(Regex("(?m)^#include (\\w+)$")) { source("${it.groupValues[1]}.glsl") }
        fun compile(type: Int, name: String, head: String): Int {
            val s = glCreateShader(type)
            glShaderSource(s, "#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n$head${source(name)}")
            glCompileShader(s)
            val ok = IntArray(1); glGetShaderiv(s, GL_COMPILE_STATUS, ok, 0)
            check(ok[0] == GL_TRUE) { "$name: ${glGetShaderInfoLog(s)}" }
            return s
        }
        val v = compile(GL_VERTEX_SHADER, "$vert.vert", ""); val f = compile(GL_FRAGMENT_SHADER, "$frag.frag", "out vec4 fragColor;\n")
        glAttachShader(id, v); glAttachShader(id, f)
        glLinkProgram(id)
        val ok = IntArray(1); glGetProgramiv(id, GL_LINK_STATUS, ok, 0)
        check(ok[0] == GL_TRUE) { "$vert/$frag: ${glGetProgramInfoLog(id)}" }
        glDeleteShader(v); glDeleteShader(f)
    }

    fun use() = glUseProgram(id)
    fun attribute(name: String) = glGetAttribLocation(id, name)
    private fun at(name: String) = locations.getOrPut(name) { glGetUniformLocation(id, name) }

    fun set(name: String, v: Double) = glUniform1f(at(name), v.toFloat())
    fun set(name: String, v: Boolean) = glUniform1f(at(name), if (v) 1f else 0f)
    fun set(name: String, x: Double, y: Double) = glUniform2f(at(name), x.toFloat(), y.toFloat())
    fun set(name: String, v: V3) = glUniform3f(at(name), v.x.toFloat(), v.y.toFloat(), v.z.toFloat())
    fun set(name: String, m: M3) = glUniformMatrix3fv(at(name), 1, true, FloatArray(9) { m.m[it].toFloat() }, 0)
    fun setMatrix4(name: String, m: FloatArray) = glUniformMatrix4fv(at(name), 1, false, m, 0)
    fun sampler(name: String, unit: Int, texture: Int) { glActiveTexture(GL_TEXTURE0 + unit); glBindTexture(GL_TEXTURE_2D, texture); glUniform1i(at(name), unit) }
}
