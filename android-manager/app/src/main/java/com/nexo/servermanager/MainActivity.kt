package com.nexo.servermanager

import android.app.Activity
import android.os.Bundle
import android.graphics.Color
import android.widget.*
import org.json.JSONObject
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private val worker = Executors.newSingleThreadExecutor()
    private val main = android.os.Handler(android.os.Looper.getMainLooper())
    private val prefs by lazy { getSharedPreferences("nexo_manager", MODE_PRIVATE) }
    private lateinit var root: LinearLayout
    private lateinit var endpoint: EditText
    private lateinit var token: EditText
    private lateinit var serverName: EditText
    private lateinit var serverPassword: EditText
    private lateinit var managerName: EditText
    private lateinit var managerUsername: EditText
    private lateinit var managerPassword: EditText
    private lateinit var managerSpinner: Spinner
    private lateinit var status: TextView
    private lateinit var serverList: LinearLayout
    private var managers = JSONArray()
    private val refreshTicker = object : Runnable {
        override fun run() {
            if (::endpoint.isInitialized && ::token.isInitialized &&
                endpoint.text.isNotBlank() && token.text.isNotBlank()) refresh()
            main.postDelayed(this, 10000)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(8, 14, 26)
        window.navigationBarColor = Color.rgb(8, 14, 26)
        buildUi()
    }

    private fun buildUi() {
        val scroll = ScrollView(this).apply { setBackgroundColor(Color.rgb(8, 14, 26)) }
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(24), dp(20), dp(32))
        }
        scroll.addView(root)
        setContentView(scroll)

        text("NEXO / SERVER", 25, Color.WHITE, true)
        text("ONLINE SERVER CONTROL", 12, Color.rgb(91, 220, 226), true)
        text("This app controls online NEXO servers only.", 13, Color.LTGRAY, false)

        cardTitle("Connection")
        endpoint = field("HTTPS server API URL", prefs.getString("endpoint", "") ?: "")
        token = field("Admin token", prefs.getString("token", "") ?: "", true)
        button("Connect and refresh") {
            prefs.edit().putString("endpoint", endpoint.text.toString().trim())
                .putString("token", token.text.toString()).putBoolean("manager_mode", false).apply()
            refresh()
        }
        status = text("Not connected", 13, Color.rgb(160, 180, 205), false)

        cardTitle("Create online server")
        serverName = field("Server name", "")
        serverPassword = field("Optional password (4-64 characters)", "", true)
        managerSpinner = Spinner(this)
        root.addView(managerSpinner, matchWrap())
        button("Create server") { createServer() }

        cardTitle("Manager assignments")
        managerName = field("Manager display name", "")
        managerUsername = field("Manager login username", "")
        managerPassword = field("Manager login password (8-64 characters)", "", true)
        button("Create manager account") { addManager() }
        button("Sign in as manager", false) { loginManager() }
        button("Refresh managers and servers", false) { refresh() }

        cardTitle("Online servers")
        serverList = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        root.addView(serverList, matchWrap())
        refresh()
        main.postDelayed(refreshTicker, 10000)
    }

    private fun text(value: String, size: Int, color: Int, bold: Boolean): TextView {
        val v = TextView(this).apply {
            text = value; textSize = size.toFloat(); setTextColor(color)
            if (bold) setTypeface(null, android.graphics.Typeface.BOLD)
            setPadding(0, dp(5), 0, dp(5))
        }
        root.addView(v, matchWrap())
        return v
    }

    private fun cardTitle(value: String) {
        val v = TextView(this).apply {
            text = value; textSize = 17f; setTextColor(Color.WHITE)
            setTypeface(null, android.graphics.Typeface.BOLD)
            setPadding(0, dp(18), 0, dp(8))
        }
        root.addView(v, matchWrap())
    }

    private fun field(hintText: String, value: String, secret: Boolean = false): EditText {
        val e = EditText(this).apply {
            hint = hintText; setText(value); textSize = 14f
            setTextColor(Color.WHITE); setHintTextColor(Color.GRAY)
            setSingleLine(true); setPadding(dp(12), dp(8), dp(12), dp(8))
            setBackgroundColor(Color.rgb(24, 37, 57))
            if (secret) inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        val p = LinearLayout.LayoutParams(-1, dp(50)).apply { bottomMargin = dp(8) }
        root.addView(e, p)
        return e
    }

    private fun button(label: String, primary: Boolean = true, action: () -> Unit) {
        val b = Button(this).apply {
            text = label; isAllCaps = false; setTextColor(Color.WHITE)
            setBackgroundColor(if (primary) Color.rgb(35, 126, 220) else Color.rgb(39, 57, 82))
            setOnClickListener { action() }
        }
        val p = LinearLayout.LayoutParams(-1, dp(48)).apply { bottomMargin = dp(7) }
        root.addView(b, p)
    }

    private fun matchWrap() = LinearLayout.LayoutParams(-1, -2)
    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    private fun request(base: String, secret: String, path: String, method: String = "GET", body: JSONObject? = null): JSONObject {
        require(base.startsWith("https://")) { "Use an HTTPS API address." }
        val conn = (URL(base.trimEnd('/') + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 10000
            readTimeout = 10000
            setRequestProperty("Authorization", "Bearer " + secret)
            setRequestProperty("Accept", "application/json")
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
        }
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val raw = stream?.bufferedReader()?.use { it.readText() } ?: "{}"
        conn.disconnect()
        val result = JSONObject(raw)
        if (code !in 200..299) throw Exception(result.optString("error", "HTTP " + code))
        return result
    }

    private fun runTask(task: () -> Unit) {
        main.post { status.text = "Working…" }
        worker.execute {
            try { task() }
            catch (e: Exception) {
                main.post { status.text = "Error: " + (e.message ?: "Request failed") }
            }
        }
    }

    private fun refresh() {
        val base = endpoint.text.toString().trim()
        val secret = token.text.toString().trim()
        runTask {
            val managerMode = prefs.getBoolean("manager_mode", false)
            val servers: JSONArray
            if (managerMode) {
                servers = request(base, secret, "/manager/servers").optJSONArray("servers") ?: JSONArray()
            } else {
                val managerResponse = request(base, secret, "/admin/managers")
                managers = managerResponse.optJSONArray("managers") ?: JSONArray()
                val labels = mutableListOf("No manager")
                for (i in 0 until managers.length()) labels.add(managers.getJSONObject(i).optString("name"))
                servers = request(base, secret, "/admin/servers").optJSONArray("servers") ?: JSONArray()
                main.post { managerSpinner.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item, labels) }
            }
            main.post {
                status.text = (if (managerMode) "Manager view · " else "Admin view · ") + servers.length() + " server records"
                renderServers(servers, base, secret)
            }
        }
    }

    private fun selectedManagerId(): String {
        val index = managerSpinner.selectedItemPosition - 1
        return if (index >= 0 && index < managers.length()) managers.getJSONObject(index).optString("id") else ""
    }

    private fun createServer() {
        val base = endpoint.text.toString().trim()
        val secret = token.text.toString().trim()
        val name = serverName.text.toString().trim()
        val password = serverPassword.text.toString()
        val managerId = selectedManagerId()
        runTask {
            require(name.isNotEmpty()) { "Enter a server name." }
            val body = JSONObject().put("name", name).put("password", password)
            if (managerId.isNotEmpty()) body.put("managerId", managerId)
            val result = request(base, secret, "/admin/servers", "POST", body)
            val server = result.optJSONObject("server")
            main.post {
                status.text = "Created server " + (server?.optString("id") ?: "")
                serverName.setText(""); serverPassword.setText("")
            }
            refreshWith(base, secret)
        }
    }

    private fun addManager() {
        val base = endpoint.text.toString().trim()
        val secret = token.text.toString().trim()
        val name = managerName.text.toString().trim()
        val username = managerUsername.text.toString().trim()
        val password = managerPassword.text.toString()
        runTask {
            require(name.isNotEmpty()) { "Enter a manager name." }
            require(username.length in 3..24) { "Username must be 3-24 characters." }
            require(password.length in 8..64) { "Password must be 8-64 characters." }
            val body = JSONObject().put("name", name).put("username", username).put("password", password)
            request(base, secret, "/admin/managers", "POST", body)
            main.post { managerName.setText(""); managerUsername.setText(""); managerPassword.setText(""); status.text = "Manager account created." }
            refreshWith(base, secret)
        }
    }

    private fun loginManager() {
        val base = endpoint.text.toString().trim()
        val username = managerUsername.text.toString().trim()
        val password = managerPassword.text.toString()
        runTask {
            require(base.startsWith("https://")) { "Enter the HTTPS API URL first." }
            require(username.isNotBlank() && password.isNotBlank()) { "Enter manager username and password." }
            val result = request(base, "", "/manager/login", "POST",
                JSONObject().put("username", username).put("password", password))
            val managerToken = result.optString("token")
            require(managerToken.isNotBlank()) { "Manager login failed." }
            prefs.edit().putString("endpoint", base).putString("token", managerToken)
                .putBoolean("manager_mode", true).apply()
            main.post { token.setText(managerToken); status.text = "Manager signed in." }
            refreshWith(base, managerToken)
        }
    }

    private fun refreshWith(base: String, secret: String) {
        val managerMode = prefs.getBoolean("manager_mode", false)
        val servers: JSONArray
        if (managerMode) {
            servers = request(base, secret, "/manager/servers").optJSONArray("servers") ?: JSONArray()
        } else {
            val managersResponse = request(base, secret, "/admin/managers")
            managers = managersResponse.optJSONArray("managers") ?: JSONArray()
            val labels = mutableListOf("No manager")
            for (i in 0 until managers.length()) labels.add(managers.getJSONObject(i).optString("name"))
            servers = request(base, secret, "/admin/servers").optJSONArray("servers") ?: JSONArray()
            main.post { managerSpinner.adapter = ArrayAdapter(this, android.R.layout.simple_spinner_dropdown_item, labels) }
        }
        main.post {
            status.text = (if (managerMode) "Manager view · " else "Admin view · ") + servers.length() + " server records"
            renderServers(servers, base, secret)
        }
    }

    private fun renderServers(servers: JSONArray, base: String, secret: String) {
        serverList.removeAllViews()
        if (servers.length() == 0) {
            val empty = TextView(this).apply {
                text = "No online servers created yet."; setTextColor(Color.LTGRAY)
                setPadding(0, dp(8), 0, dp(8))
            }
            serverList.addView(empty)
            return
        }
        for (i in 0 until servers.length()) {
            val server = servers.getJSONObject(i)
            val id = server.optString("id")
            val running = server.optString("status", "running") == "running"
            val panel = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(14), dp(12), dp(14), dp(12))
                setBackgroundColor(Color.rgb(20, 32, 50))
            }
            val title = TextView(this).apply {
                text = server.optString("name") + " · " + if (running) "ONLINE" else "OFFLINE"
                textSize = 16f; setTextColor(if (running) Color.rgb(91, 220, 170) else Color.LTGRAY)
                setTypeface(null, android.graphics.Typeface.BOLD)
            }
            val details = TextView(this).apply {
                text = "Code: " + id + "\nPlayers: " + server.optInt("playerCount") + "/" +
                    server.optInt("maxPlayers") + "\nManager: " + server.optString("managerName", "Not assigned") +
                    "\nPassword: " + if (server.optBoolean("passwordProtected")) "Protected" else "None"
                textSize = 13f; setTextColor(Color.LTGRAY); setPadding(0, dp(5), 0, dp(6))
            }
            val action = Button(this).apply {
                text = if (running) "Turn server OFF" else "Turn server ON"
                isAllCaps = false
                setOnClickListener { setServerState(id, if (running) "stop" else "start", base, secret) }
            }
            panel.addView(title); panel.addView(details); panel.addView(action)
            val p = LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(10) }
            serverList.addView(panel, p)
        }
    }

    private fun setServerState(id: String, action: String, base: String, secret: String) {
        runTask {
            val route = if (prefs.getBoolean("manager_mode", false)) "/manager/servers/" else "/admin/servers/"
            request(base, secret, route + id + "/action", "POST", JSONObject().put("action", action))
            main.post { status.text = "Server " + id + ": " + action + " requested." }
            refreshWith(base, secret)
        }
    }

    override fun onDestroy() {
        main.removeCallbacks(refreshTicker)
        worker.shutdownNow()
        super.onDestroy()
    }
}
