(function () {
    'use strict';

    (function () {
        var _store = {};
        try { localStorage.setItem('__ep_test__', '1'); localStorage.removeItem('__ep_test__'); }
        catch (e) {
            var _ls = {
                getItem: function (k) { return _store.hasOwnProperty(k) ? _store[k] : null; },
                setItem: function (k, v) { _store[k] = String(v); },
                removeItem: function (k) { delete _store[k]; },
                clear: function () { _store = {}; }
            };
            Object.defineProperty(window, 'localStorage', { value: _ls, configurable: true });
        }
    })();

    var DEMO_TOKEN = 'demo';
    var _DEMO_MODE = true;
    var _mockEvents = [];
    var _wsTimer = null;

    var NOW = Date.now() / 1000;
    // 时间漂移：定时器里重算 NOW，长开的演示页相对时间不会停住
    setInterval(function () { NOW = Date.now() / 1000; }, 30000);
    var START_TIME = NOW - (3 * 86400 + 7 * 3600 + 42 * 60);

    function _r(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
    function _pick(arr) { return arr[_r(0, arr.length - 1)]; }
    function _delay(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

    var ADAPTERS = ['Yunhu', 'OneBot11', 'Telegram', 'Discord', 'Kook'];
    var BOT_NAMES = { Yunhu: 'YunhuBot', OneBot11: 'OneBot11', Telegram: 'ErisPulseBot', Discord: 'ErisPulse#0001', Kook: 'ErisBot' };
    var USERS = ['user_001', 'user_002', 'user_101', 'user_202', 'user_303', 'user_404', 'user_555'];
    var GROUPS = ['group_1001', 'group_1002', 'group_2001', 'group_3001'];
    var MSGS = [
        '你好呀！', '/help', '今天天气怎么样？', '/weather 北京', '哈哈哈太好笑了',
        '有人在线吗？', '/status', '晚安~', '早上好！', '这是什么功能？',
        '帮我查一下天气', '/echo Hello World', '今天吃什么好呢？', '测试消息',
        '收到！', '好的好的', '了解一下', '看看这个', '666', '牛啊'
    ];
    // 通知事件 detail_type 为语义子类型（见 SDK event-conversion.md）
    var NOTICE_TYPES = ['group_member_increase', 'group_member_decrease', 'friend_increase', 'friend_decrease', 'group_ban', 'group_admin'];
    var REQUEST_TYPES = ['friend', 'group_invite'];
    var META_TYPES = ['heartbeat', 'lifecycle'];
    var LOG_MODULES = ['Dashboard', 'Core', 'HelpModule', 'Cron', 'Weather', 'OpenAI', 'Server', 'Adapter.onebot11', 'Adapter.telegram'];
    var LOG_LEVELS = ['DEBUG', 'INFO', 'INFO', 'INFO', 'WARNING', 'ERROR'];
    var LOG_MSGS = [
        'Module loaded successfully', 'Event dispatched: message/private',
        'Bot online: qq/bot_001', 'Command executed: /help',
        'Configuration updated', 'Adapter started: telegram',
        'Connection established', 'Processing message from user_001',
        'Heartbeat received', 'Cache cleared',
        'Rate limit approaching', 'Retry connection in 5s',
        'Token verified', 'WebSocket client connected',
        'Module unloaded: test_module', 'Response sent to group_1001',
        'Scheduled task executed', 'Storage cleanup completed',
        'Failed to parse message segment', 'Timeout waiting for response',
        'Package installed: ErisPulse-Weather', 'Lifecycle event: module.load'
    ];

    function _genEvents(count) {
        var events = [];
        for (var i = 0; i < count; i++) {
            var typeRoll = Math.random();
            var type, detailType, platform, altMessage;
            if (typeRoll < 0.7) {
                type = 'message';
                detailType = _pick(['private', 'group', 'group', 'private', 'channel']);
                platform = _pick(ADAPTERS.filter(function (a) { return a !== 'onebot'; }));
                altMessage = _pick(MSGS);
            } else if (typeRoll < 0.85) {
                type = 'notice';
                detailType = _pick(NOTICE_TYPES);
                platform = _pick(ADAPTERS);
                altMessage = detailType;
            } else if (typeRoll < 0.93) {
                type = 'request';
                detailType = _pick(REQUEST_TYPES);
                platform = _pick(ADAPTERS);
                altMessage = detailType;
            } else {
                type = 'meta';
                detailType = _pick(META_TYPES);
                platform = _pick(ADAPTERS);
                altMessage = detailType;
            }
            events.push({
                id: 'evt_' + _r(10000, 99999),
                time: NOW - _r(0, 3600 * 24),
                type: type,
                detail_type: detailType,
                platform: platform,
                sub_type: '',
                self_id: 'bot_' + _r(1, 5),
                user_id: _pick(USERS),
                group_id: detailType === 'group' || detailType === 'group_member_increase' ? _pick(GROUPS) : '',
                alt_message: altMessage
            });
        }
        events.sort(function (a, b) { return a.time - b.time; });
        return events;
    }

    function _fmtTs(epochSec) {
        var d = new Date(epochSec * 1000);
        function _p(n) { return (n < 10 ? '0' : '') + n; }
        return d.getFullYear() + '-' + _p(d.getMonth() + 1) + '-' + _p(d.getDate()) + ' ' + _p(d.getHours()) + ':' + _p(d.getMinutes()) + ':' + _p(d.getSeconds());
    }

    function _genLogs(count) {
        var logs = [];
        for (var i = 0; i < count; i++) {
            logs.push({
                timestamp: _fmtTs(NOW - _r(0, 3600 * 6)),
                level: _pick(LOG_LEVELS),
                module: _pick(LOG_MODULES),
                message: _pick(LOG_MSGS)
            });
        }
        logs.sort(function (a, b) { return a.timestamp < b.timestamp ? 1 : -1; });
        return logs;
    }

    function _genLifecycle(count) {
        var eventTypes = [
            'core.init.start', 'core.init.complete', 'module.register', 'module.load',
            'module.init', 'adapter.load', 'adapter.start', 'adapter.status.change',
            'server.start', 'server.request', 'adapter.bot.online', 'command.matched',
            'command.executed', 'message.sending', 'message.sent'
        ];
        var items = [];
        for (var i = 0; i < count; i++) {
            var ev = _pick(eventTypes);
            items.push({
                event: ev,
                timestamp: START_TIME + i * _r(30, 600),
                data: { module: ev.split('.')[0] || '' },
                source: ev.split('.')[0] || '',
                msg: ev
            });
        }
        return items;
    }

    function _genAudit(count) {
        var actions = [
            'load_module', 'load_adapter', 'config_update', 'storage_set',
            'package_install', 'clear_events', 'restart_framework'
        ];
        var items = [];
        for (var i = 0; i < count; i++) {
            items.push({
                timestamp: NOW - _r(0, 3600 * 48),
                action: _pick(actions),
                detail: 'Demo audit entry #' + (i + 1),
                ip: '192.168.' + _r(1, 255) + '.' + _r(1, 255)
            });
        }
        items.sort(function (a, b) { return a.timestamp - b.timestamp; });
        return items;
    }

    _mockEvents = _genEvents(50);

var STORE_DATA = {"last_updated":"2026-08-05T05:18:07Z","modules":{"Dashboard":{"package":"ErisPulse-Dashboard","version":"2.8.6","author":"ErisPulse","description":"Web admin panel — system monitor, module management, config editor & event stream | Web 管理面板 — 系统监控、模块管理、配置编辑、事件流查看","min_sdk_version":"2.4.0","repository":"https://github.com/ErisPulse/ErisPulse-Dashboard","official":true,"tags":["dashboard","webui","admin","management","monitor"],"submitted_at":"2026-04-06T07:05:21Z"},"HelpModule":{"package":"ErisPulse-HelpModule","version":"2.1.2","author":"wsu2059q","description":"为统一的命令系统提供一个help命令，用来在平台查看现有命令","min_sdk_version":"2.2.0","repository":"https://github.com/wsu2059q/ErisPulse-HelpModule","official":false,"tags":["help","command","命令列表"],"submitted_at":"2026-01-25T12:57:42Z"},"Cron":{"category":1,"package":"ErisPulse-Cron","version":"1.0.1","author":"wsu2059q","description":"ErisPulse 定时任务调度模块 - 支持一次性/间隔/Cron定时，回调传参，SQLite持久化","min_sdk_version":"2.4.3","repository":"https://github.com/wsu2059q/ErisPulse-Cron","official":false,"tags":["cron","定时任务","调度","scheduler"],"submitted_at":"2026-05-13T08:52:32Z"},"UmaMusume":{"category":2,"package":"ErisPulse-UmaMusume","version":"1.0.0","author":"CyanTea","description":"ErisPulse的赛马娘主题机器人模块","min_sdk_version":"2.3.8","repository":"https://codeberg.org/ybr/ErisPulse-UmaMusume","official":false,"tags":["赛马娘","娱乐","塔罗牌"],"submitted_at":"2026-05-04T14:14:42Z"},"Feedback":{"package":"ErisPulse-Feedback","version":"1.1.2","author":"wsu2059","description":"ErisPulse 反馈系统模块，支持反馈提交、状态管理、多群聊反馈组和数据导入导出","min_sdk_version":"2.3.0","repository":"https://github.com/wsu2059q/ErisPulse-Feedback","official":false,"tags":["反馈","feedback","群组管理","权限控制"],"submitted_at":"2026-03-16T13:11:57Z"},"EditVideoPlayer":{"package":"ErisPulse-EditVideoPlayer","version":"1.0.1","author":"wsu2059q","description":"一个通用的视频播放器模块，可将视频转换为点阵字符并在支持消息编辑的平台上播放","min_sdk_version":"2.1.14-alpha.1","repository":"https://github.com/wsu2059q/ErisPulse-EditVideoPlayer","official":false,"tags":["player","视频播放","编辑消息","editor"],"submitted_at":"2026-01-25T12:57:42Z"},"InfoQuery":{"package":"ErisPulse-InfoQuery","version":"1.0.0","author":"wsu2059q","description":"信息统计查询模块，用于查询InfoStats收集的统计数据","min_sdk_version":"2.1.14-alpha.1","repository":"https://github.com/wsu2059q/ErisPulse-InfoQuery","official":false,"tags":["信息查询","InfoStats"],"submitted_at":"2026-01-25T12:57:42Z"},"XiaomiMarathon":{"package":"ErisPulse-XiaomiMarathon","version":"1.0.1","author":"wsu2059q","description":"小米马拉松模拟器","min_sdk_version":"2.1.10","repository":"https://github.com/wsu2059q/ErisPulse-XiaomiMarathon","official":false,"tags":["小米马拉松","小米"],"submitted_at":"2025-07-29T04:01:30Z"},"InfoStats":{"category":7,"package":"ErisPulse-InfoStats","version":"1.0.0","author":"wsu2059q","description":"Event listener & statistics module for analytics | 信息统计模块 — 监听事件并统计分析","min_sdk_version":"2.1.14-alpha.1","repository":"https://github.com/wsu2059q/ErisPulse-InfoStats","official":true,"tags":["统计","monitoring","analytics","事件跟踪","data-analysis"],"submitted_at":"2026-01-25T12:57:42Z"},"GitHubParser":{"package":"ErisPulse-GitHubParser","version":"3.0.0","author":"wsu2059q","description":"GitHub链接解析模块，自动解析消息中的仓库/Issue/PR信息并以最佳格式展示","min_sdk_version":"2.1.10","repository":"https://github.com/wsu2059q/ErisPulse-GitHubParser","official":false,"tags":["github","解析"],"submitted_at":"2025-07-23T01:40:06Z"},"Weather":{"category":1,"package":"ErisPulse-Weather","version":"1.2.0","author":"ShanFish","description":"天气查询，支持绑定城市、今日天气、五日天气","min_sdk_version":"2.0.0","repository":"https://github.com/shanfishapp/ErisPulse-Weather","official":false,"tags":["天气","Weather"],"submitted_at":"2025-07-20T18:05:38Z"},"QvQChat":{"category":5,"package":"ErisPulse-QvQChat","version":"2.7.0","author":"wsu2059q","description":"一个基于多AI协同的智能对话模块，让AI像真人一样自然参与聊天","min_sdk_version":"2.3.0","repository":"https://github.com/wsu2059q/ErisPulse-QvQChat","official":false,"tags":["QvQChat","AI"],"submitted_at":"2026-01-25T12:57:42Z"},"OpenAI":{"category":5,"package":"ErisPulse-OpenAI","version":"2.1.3","author":"wsu2059q","description":"A unified OpenAI API wrapper module for ErisPulse | OpenAI 通用接口封装模块","min_sdk_version":"2.0.0","repository":"https://github.com/ErisPulse/ErisPulse-OpenAI","official":true,"tags":["OpenAI","AI"],"submitted_at":"2025-07-15T08:58:41Z"},"AIChat":{"category":5,"package":"ErisPulse-AIChat","version":"3.0.4","author":"wsu2059q","description":"AIChat 聊天机器人模块（停更）","min_sdk_version":"2.0.0","repository":"https://github.com/wsu2059q/ErisPulse-AIChat","official":false,"tags":["AIChat","AI"],"submitted_at":"2025-07-15T14:11:20Z"},"SeTu":{"category":2,"package":"ErisPulse-SeTu","version":"1.2.0","author":"ShanFish","description":"简单的色图模块","min_sdk_version":"2.0.0","repository":"https://github.com/shanfishapp/ErisPulse-GetSeTu","official":false,"tags":["色图","SeTu"],"submitted_at":"2025-07-15T08:31:44Z"},"SystemStatus":{"package":"ErisPulse-SystemStatus","version":"1.0.3","author":"ShanFish","description":"提供获取系统内存、CPU、硬盘占用的接口","min_sdk_version":"2.0.0","repository":"https://github.com/shanfishapp/ErisPulse-SystemStatus","official":false,"tags":["system-info","api"],"submitted_at":"2025-07-14T10:40:27Z"},"ServerStatusMonitor":{"package":"ErisPulse-ServerStatusMonitor","version":"1.1.1","author":"wsu2059q","description":"系统信息查询模块-平台模块","repository":"https://github.com/wsu2059q/ErisPulse-ServerStatusMonitor","official":false,"tags":[],"submitted_at":"2025-07-14T10:40:27Z"},"AdminControl":{"category":3,"package":"ErisPulse-AdminControl","version":"2.0.0","author":"wsu2059q","description":"ErisPulse 管理控制模块 - 提供框架管理和命令执行功能","min_sdk_version":"2.3.4-dev.3","repository":"https://github.com/wsu2059q/ErisPulse-AdminControl","official":false,"tags":["admin","management","控制","framework"],"submitted_at":"2026-02-08T17:48:01Z"},"EmailForwarder":{"package":"ErisPulse-EmailForwarder","version":"1.0.1","author":"wsu2059q","description":"监听邮件适配器并将邮件转发到其他平台的 ErisPulse 模块","min_sdk_version":"2.3.0","repository":"https://github.com/wsu2059q/ErisPulse-EmailForwarder","official":false,"tags":["email","forwarder","邮件转发"],"submitted_at":"2026-02-12T21:37:45Z"},"DFAFilter":{"package":"ErisPulse-DFAFilter","version":"2.0.0","author":"wsu2059q","description":"基于DFA算法的敏感词过滤模块，支持实时检测、自动替换和动态更新词库","min_sdk_version":"2.1.14-alpha.1","repository":"https://github.com/wsu2059q/ErisPulse-DFAFilter","official":false,"tags":["敏感词过滤","DFA","过滤","filter"],"submitted_at":"2026-02-25T16:03:32Z"},"GitHubWebhook":{"package":"ErisPulse-GitHubWebhook","version":"1.2.1","author":"wsu2059","description":"GitHub Webhook 聚合器模块，支持将 GitHub 事件转发到聊天平台","min_sdk_version":"2.3.0","repository":"https://github.com/wsu2059/ErisPulse-GitHubWebhook","official":false,"tags":["github","webhook","事件转发"],"submitted_at":"2026-02-26T09:19:25Z"},"NekoCare":{"category":2,"package":"ErisPulse-NekoCare","version":"2.2.1","author":"wsu2059q, lin","description":"NekoCare - 虚拟猫猫养成模块","min_sdk_version":"2.2.0","repository":"https://github.com/wsu2059q/ErisPulse-NekoCare","official":false,"tags":["neko","virtual-pet","猫猫养成"],"submitted_at":"2026-04-11T17:42:22Z"},"InteractiveTest":{"package":"ErisPulse-InteractiveTest","version":"1.0.0","author":"wsu2059q","description":"ErisPulse 交互式对话与 OneBot12 消息构建器功能测试模块，类似echo模块但功能更强大","min_sdk_version":"2.3.0","repository":"https://github.com/wsu2059q/ErisPulse-InteractiveTest","official":false,"tags":["测试","交互","echo","诊断"],"submitted_at":"2026-04-14T06:32:31Z"},"ChatSonar":{"category":7,"package":"ErisPulse-ChatSonar","version":"1.2.5","author":"wsu2059q","description":"消息声呐 - 可视化群聊社交距离与岛屿群落","min_sdk_version":"2.4.0","repository":"https://github.com/wsu2059q/ErisPulse-ChatSonar","official":false,"tags":["social-graph","chat-analysis","visualization","group-chat"],"submitted_at":"2026-04-27T01:19:51Z"},"UniBind":{"package":"ErisPulse-UniBind","version":"1.0.0","author":"wsu2059q","description":"跨平台用户身份绑定模块，通过验证码关联不同平台的同一用户","min_sdk_version":"2.4.3","repository":"https://github.com/ErisPulse/ErisPulse-UniBind","official":false,"tags":["身份绑定","跨平台","unibind","identity"],"submitted_at":"2026-05-04T14:14:42Z"},"BiliParser":{"package":"ErisPulse-BiliParser","version":"1.1.1","author":"wsu2059q","description":"B站视频解析模块，自动解析消息中的B站视频链接并展示详细信息","min_sdk_version":"2.4.0","repository":"https://github.com/wsu2059q/ErisPulse-BiliParser","official":false,"tags":["bilibili","解析","视频","parser"],"submitted_at":"2026-05-02T13:31:13Z"},"RssReader":{"category":1,"package":"ErisPulse-RssReader","version":"1.1.2","author":"wsu2059q","description":"RSS订阅器模块——在聊天中订阅任意RSS/Atom源，自动推送更新","min_sdk_version":"2.0.0","repository":"https://github.com/ErisPulse/ErisPulse-RssReader","official":false,"tags":["rss","atom","订阅","news"],"submitted_at":"2026-05-07T14:57:57Z"},"Raffle":{"category":4,"package":"ErisPulse-Raffle","version":"1.0.1","author":"ErisPulse","description":"General raffle module with Dashboard visualization, keyword signup & draw animation | 通用抽奖模块 — Dashboard 可视化管理、群聊关键词报名、开奖动画、广播通知","min_sdk_version":"2.4.0","repository":"https://github.com/ErisPulse/ErisPulse-Raffle","official":true,"tags":["抽奖","raffle","lottery","dashboard","通知"],"submitted_at":"2026-05-17T16:01:16Z"},"AdapterConfig":{"package":"ErisPulse-AdapterConfig","version":"1.0.0","author":"ErisPulse","description":"Dashboard extension for visually configuring adapter parameters | Dashboard 适配器配置扩展 — 可视化界面快速配置适配器参数","min_sdk_version":"2.0.0","repository":"https://github.com/ErisPulse/ErisPulse-Dash-AdapterConfig","official":true,"tags":["dashboard","适配器配置","adapter","config"],"submitted_at":"2026-05-20T12:35:28Z"},"DashChat":{"package":"ErisPulse-DashChat","version":"1.0.0","author":"樱城の心","description":"跨平台实时消息收发模块，提供一个类即时通讯的聊天界面，支持用户在仪表盘内与各个平台进行对话","repository":"https://github.com/wsu2059q/ErisPulse-DashChat","official":false,"verified":true,"submitted_by":"YingXinche","submitted_by_uid":"yunhu:5197892","oauth_provider":"yunhu","tags":["dashboard","chat"],"hidden":true,"submitted_at":"2026-05-25T15:17:20Z","min_sdk_version":"2.5.0"},"Echo":{"package":"ErisPulse-Echo","version":"1.0.0","author":"樱城の心","description":"Echo - 回显消息内容，支持文本、图片等多种类型，支持引用回显","repository":"https://github.com/wsu2059q/ErisPulse-Echo","official":false,"verified":true,"submitted_by":"YingXinche","submitted_by_uid":"yunhu:5197892","oauth_provider":"yunhu","tags":["Echo","回显"],"min_sdk_version":"2.4.0","submitted_at":"2026-05-26T07:15:56Z"},"MyServer":{"category":1,"package":"ErisPulse-MyServer","version":"1.0.0","author":"樱城の心","description":"服务器管理模块 - 支持远程监控、WebSocket终端、Dashboard管理","repository":"https://github.com/wsu2059q/ErisPulse-MyServer","official":false,"verified":true,"submitted_by":"樱城の心","submitted_by_uid":"yunhu:5197892","oauth_provider":"yunhu","tags":["工具"],"min_sdk_version":"2.4.5","submitted_at":"2026-05-30T07:07:41Z"},"CopyCat":{"package":"ErisPulse-CopyCat","version":"1.0.1","author":"樱城の心","description":"复读机模块 - 检测群聊/私聊中连续重复消息并自动复读","repository":"https://github.com/wsu2059q/ErisPulse-CopyCat","official":false,"verified":true,"submitted_by":"樱城の心","submitted_by_uid":"yunhu:5197892","oauth_provider":"yunhu","submitted_at":"2026-07-09T06:40:54Z","tags":["复读机"],"min_sdk_version":"2.4.6"},"RateLimiter":{"package":"ErisPulse-RateLimiter","version":"1.0.0","author":"樱城の心","description":"ErisPulse message rate limiting module to prevent spam, supports fixed/sliding window, multi-dimensional limiting, and whitelist immunity | ErisPulse 消息速率限制模块，防止刷屏，支持固定/滑动窗口、多维度限流、白名单免疫","repository":"https://github.com/wsu2059q/ErisPulse-RateLimiter","official":false,"verified":true,"submitted_by":"樱城の心","submitted_by_uid":"yunhu:5197892","oauth_provider":"yunhu","submitted_at":"2026-07-09T06:42:29Z","tags":["限流","反刷屏","熔断","保护","窗口","滑动窗口","固定窗口","白名单","多维","消息","拦截","流控","rate","limiter","spam","guard","window","whitelist","throttle","protect","filter"],"min_sdk_version":"2.5.3"},"MsgCounter":{"category":7,"package":"ErisPulse-MsgCounter","version":"1.1.0","author":"Future Tasks","description":"一个用于统计消息的模块，末日水系列机器人同款","repository":"https://github.com/Teddyxiongtdx/YBot-Ep-MsgCounter","official":false,"verified":true,"submitted_by":"Future Tasks","submitted_by_uid":"yunhu:7384288","oauth_provider":"yunhu","submitted_at":"2026-07-13T03:22:31Z","tags":[],"min_sdk_version":">=2.4.6"},"Takumi":{"package":"ErisPulse-Takumi","version":"1.2.0","author":"ccd2s","description":"Use takumi-py to quickly render images.","min_sdk_version":"2.7.0-dev.0","repository":"https://github.com/ccd2s/ErisPulse-Takumi","official":false,"verified":true,"tags":["图片渲染","render","html","svg","font","字体"],"submitted_at":"2026-08-04T00:00:00Z"}},"adapters":{"Yunhu":{"category":6,"package":"ErisPulse-YunhuAdapter","author":"wsu2059q","version":"4.2.0","description":"ErisPulse Yunhu adapter — enterprise IM over WebSocket/Webhook | ErisPulse 云湖适配器 — 企业 IM，WebSocket / Webhook 双模式","repository":"https://github.com/ErisPulse/ErisPulse-YunhuAdapter","official":true,"tags":["adapter","yunhu"],"min_sdk_version":"2.4.6","submitted_at":"2025-07-14T10:40:27Z"},"OneBot11":{"category":6,"package":"ErisPulse-OneBot11Adapter","author":"wsu2059q","version":"4.1.2","description":"ErisPulse OneBot11 adapter — compatible with any OneBot v11 implementation | ErisPulse OneBot11 适配器 — 兼容任意 OneBot V11 协议实现","repository":"https://github.com/ErisPulse/ErisPulse-OneBot11Adapter","official":true,"tags":["adapter","onebot11"],"submitted_at":"2025-07-14T10:40:27Z"},"OneBot12":{"category":6,"package":"ErisPulse-OneBot12Adapter","author":"wsu2059q","version":"4.0.1","description":"ErisPulse OneBot12 adapter — baseline protocol, multi-account & dual-mode | ErisPulse OneBot12 适配器 — 基线协议，多账户 / Server·Client 双模式","repository":"https://github.com/ErisPulse/ErisPulse-OneBot12Adapter","official":true,"tags":["adapter","onebot12"],"min_sdk_version":"2.4.6","submitted_at":"2026-01-25T12:57:42Z"},"Telegram":{"category":6,"package":"ErisPulse-TelegramAdapter","author":"wsu2059q","version":"4.1.0","description":"ErisPulse Telegram adapter — Bot API with multi-account & rich media | ErisPulse Telegram 适配器 — Bot API，多账户 + 富媒体","repository":"https://github.com/ErisPulse/ErisPulse-TelegramAdapter","official":true,"tags":["adapter","telegram"],"min_sdk_version":"2.4.6","submitted_at":"2025-07-17T01:54:15Z"},"Email":{"category":6,"package":"ErisPulse-EmailAdapter","author":"wsu2059q","version":"4.1.0","description":"ErisPulse Email adapter — turn any mailbox into a Bot | ErisPulse 邮箱适配器 — 把任意邮箱变成机器人","repository":"https://github.com/ErisPulse/ErisPulse-EmailAdapter","official":true,"tags":["adapter","mail","email"],"submitted_at":"2025-07-21T08:56:52Z"},"YunhuUser":{"category":6,"package":"ErisPulse-YunhuUserAdapter","author":"wsu2059q","version":"4.0.0","description":"ErisPulse Yunhu-User adapter — driven by user-account protocol | ErisPulse 云湖用户适配器 — 用户账户协议驱动","repository":"https://github.com/wsu2059q/ErisPulse-YunhuUserAdapter","official":true,"tags":["adapter","yunhu","user"],"min_sdk_version":"2.4.6","submitted_at":"2026-02-14T18:05:15Z"},"sandbox":{"category":6,"package":"ErisPulse-SandboxAdapter","author":"ErisPulse","version":"4.0.2","description":"ErisPulse Sandbox adapter — test your Bot in a web UI, zero setup | ErisPulse 沙箱适配器 — 网页 UI 调试，零平台接入即测即用","repository":"https://github.com/ErisPulse/ErisPulse-SandboxAdapter","official":true,"tags":["adapter","sandbox","调试"],"min_sdk_version":"2.4.6","submitted_at":"2026-01-25T18:24:18Z"},"Kook":{"category":6,"package":"ErisPulse-KookAdapter","author":"ShanFish","version":"4.0.0","description":"ErisPulse Kook adapter — messages, KMarkdown & cards | ErisPulse Kook 适配器 — 消息收发，KMarkdown / 卡片","repository":"https://github.com/shanfishapp/ErisPulse-KookAdapter","official":true,"tags":["adapter","kook"],"submitted_at":"2026-04-12T04:42:32Z"},"Discord":{"category":6,"package":"ErisPulse-DiscordAdapter","author":"ErisPulse","version":"4.1.0","description":"ErisPulse Discord adapter — Gateway WS + REST API v10 | ErisPulse Discord 适配器 — Gateway WebSocket + REST API v10","repository":"https://github.com/ErisPulse/ErisPulse-DiscordAdapter","official":true,"tags":["adapter","Discord"],"submitted_at":"2026-06-16T05:38:05Z"},"WechatMp":{"category":6,"package":"ErisPulse-WechatMpAdapter","author":"ErisPulse","version":"4.0.0","description":"ErisPulse WeChat MP adapter — webhook callback + customer/template messages | ErisPulse 微信公众号适配器 — Webhook 回调 + 客服 / 模板消息","repository":"https://github.com/ErisPulse/ErisPulse-WechatMpAdapter","official":true,"tags":["adapter","wechat","微信","公众号"],"submitted_at":"2026-06-16T07:32:08Z"},"Matrix":{"category":6,"package":"ErisPulse-MatrixAdapter","author":"wsu2059","version":"4.1.0","description":"ErisPulse Matrix adapter — decentralized chat via long-polling sync | ErisPulse Matrix 适配器 — 去中心化协议，Long Polling 同步","repository":"https://github.com/ErisPulse/ErisPulse-MatrixAdapter","official":true,"tags":["adapter","matrix"],"submitted_at":"2026-04-25T14:54:50Z"},"QQBot":{"category":6,"package":"ErisPulse-QQBotAdapter","author":"wsu2059","version":"4.0.2","description":"ErisPulse QQ Official Bot adapter — groups, DMs & channels | ErisPulse QQ 官方机器人适配器 — 群聊 / 私聊 / 频道","repository":"https://github.com/ErisPulse/ErisPulse-QQBotAdapter","official":true,"tags":["bot","adapter","qq","qbot"],"min_sdk_version":"2.4.6","submitted_at":"2026-04-25T14:54:50Z"},"Ideaura":{"category":6,"package":"ErisPulse-Ideaura","author":"ErisPulse","version":"4.0.1","description":"ErisPulse Ideaura (Allons) adapter — multi-scenario chat platform | ErisPulse 花枫咖啡馆(Allons)适配器 — 多场景聊天平台","repository":"https://github.com/ErisPulse/ErisPulse-Ideaura","official":true,"tags":["adapter","ideaura","allons"],"submitted_at":"2026-05-09T16:23:30Z"},"Webhook":{"category":6,"package":"ErisPulse-WebhookAdapter","author":"ErisPulse","version":"4.0.1","description":"ErisPulse Webhook adapter — a low-code HTTP bridge to any system | ErisPulse Webhook 适配器 — 通用 HTTP 桥接，低代码接任意系统","repository":"https://github.com/ErisPulse/ErisPulse-WebhookAdapter","official":true,"tags":["adapter","webhook"],"submitted_at":"2026-06-16T03:37:55Z"},"Terminal":{"category":6,"package":"ErisPulse-TerminalAdapter","author":"ErisPulse","version":"1.0.0","description":"ErisPulse Terminal adapter — the terminal is the chat, zero-config | ErisPulse 终端适配器 — 命令行即聊天，零配置开发调试","repository":"https://github.com/ErisPulse/ErisPulse-TerminalAdapter","official":true,"tags":["adapter","terminal","cli","debug"],"min_sdk_version":"2.7.0","submitted_at":"2026-08-03T00:00:00Z"}},"drivers":{"MySQL":{"package":"ErisPulse-Storage-MySQL","version":"0.1.2","author":"ErisPulse","description":"MySQL / MariaDB storage driver — async-native, fail-soft, drop-in via config | MySQL / MariaDB 存储驱动——异步原生、故障软降级、改配置即用","min_sdk_version":"2.12.1","repository":"https://github.com/ErisPulse/ErisPulse-Storage-MySQL","official":true,"verified":true,"category":1,"tags":["存储","驱动","mysql"],"i18n":["en","zh"],"submitted_at":"2026-12-10T14:19:13Z"},"PostgreSQL":{"package":"ErisPulse-Storage-Postgres","version":"0.1.2","author":"ErisPulse","description":"PostgreSQL storage driver — async-native, fail-soft, drop-in via config | PostgreSQL 存储驱动——异步原生、故障软降级、改配置即用","min_sdk_version":"2.12.1","repository":"https://github.com/ErisPulse/ErisPulse-Storage-Postgres","official":true,"verified":true,"category":1,"tags":["存储","驱动","postgres"],"i18n":["en","zh"],"submitted_at":"2026-12-10T14:19:13Z"}},"clis":{"DemoCli":{"package":"ErisPulse-DemoCli","version":"1.0.0","author":"ErisPulse","description":"Demo CLI extension — scaffold & diagnostics commands for epsdk | 演示 CLI 扩展——epsdk 脚手架与诊断命令","min_sdk_version":"2.13.0","repository":"https://github.com/ErisPulse/ErisPulse-CliTemplate","official":true,"verified":true,"tags":["cli","命令","脚手架"],"submitted_at":"2026-12-10T14:19:13Z"}}};

    var _installedVersions = {
        'erispulse': '2.12.2',
        'erispulse-dashboard': '2.8.6'
    };

var _MODULES_LIST = [{"name":"Dashboard","type":"module","enabled":true,"loaded":true,"version":"2.8.6","author":"ErisPulse","description":"Web admin panel — system monitor, module management, config editor & event stream","package":"ErisPulse-Dashboard","has_config":false},{"name":"HelpModule","type":"module","enabled":true,"loaded":true,"version":"2.1.2","author":"wsu2059q","description":"为统一的命令系统提供一个help命令，用来在平台查看现有命令","package":"ErisPulse-HelpModule","has_config":true},{"name":"Cron","type":"module","enabled":true,"loaded":true,"version":"1.0.1","author":"wsu2059q","description":"ErisPulse 定时任务调度模块 - 支持一次性/间隔/Cron定时，回调传参，SQLite持久化","package":"ErisPulse-Cron","has_config":false},{"name":"UmaMusume","type":"module","enabled":true,"loaded":true,"version":"1.0.0","author":"CyanTea","description":"ErisPulse的赛马娘主题机器人模块","package":"ErisPulse-UmaMusume","has_config":false},{"name":"Feedback","type":"module","enabled":true,"loaded":true,"version":"1.1.2","author":"wsu2059","description":"ErisPulse 反馈系统模块，支持反馈提交、状态管理、多群聊反馈组和数据导入导出","package":"ErisPulse-Feedback","has_config":false},{"name":"EditVideoPlayer","type":"module","enabled":true,"loaded":true,"version":"1.0.1","author":"wsu2059q","description":"一个通用的视频播放器模块，可将视频转换为点阵字符并在支持消息编辑的平台上播放","package":"ErisPulse-EditVideoPlayer","has_config":false},{"name":"InfoQuery","type":"module","enabled":true,"loaded":true,"version":"1.0.0","author":"wsu2059q","description":"信息统计查询模块，用于查询InfoStats收集的统计数据","package":"ErisPulse-InfoQuery","has_config":false},{"name":"XiaomiMarathon","type":"module","enabled":true,"loaded":true,"version":"1.0.1","author":"wsu2059q","description":"小米马拉松模拟器","package":"ErisPulse-XiaomiMarathon","has_config":false},{"name":"InfoStats","type":"module","enabled":true,"loaded":true,"version":"1.0.0","author":"wsu2059q","description":"Event listener & statistics module for analytics","package":"ErisPulse-InfoStats","has_config":false},{"name":"GitHubParser","type":"module","enabled":true,"loaded":true,"version":"3.0.0","author":"wsu2059q","description":"GitHub链接解析模块，自动解析消息中的仓库/Issue/PR信息并以最佳格式展示","package":"ErisPulse-GitHubParser","has_config":false},{"name":"Weather","type":"module","enabled":true,"loaded":true,"version":"1.2.0","author":"ShanFish","description":"天气查询，支持绑定城市、今日天气、五日天气","package":"ErisPulse-Weather","has_config":true},{"name":"QvQChat","type":"module","enabled":true,"loaded":true,"version":"2.7.0","author":"wsu2059q","description":"一个基于多AI协同的智能对话模块，让AI像真人一样自然参与聊天","package":"ErisPulse-QvQChat","has_config":false},{"name":"OpenAI","type":"module","enabled":true,"loaded":true,"version":"2.1.3","author":"wsu2059q","description":"A unified OpenAI API wrapper module for ErisPulse","package":"ErisPulse-OpenAI","has_config":false},{"name":"AIChat","type":"module","enabled":true,"loaded":true,"version":"3.0.4","author":"wsu2059q","description":"AIChat 聊天机器人模块（停更）","package":"ErisPulse-AIChat","has_config":false},{"name":"SeTu","type":"module","enabled":true,"loaded":true,"version":"1.2.0","author":"ShanFish","description":"简单的色图模块","package":"ErisPulse-SeTu","has_config":false},{"name":"SystemStatus","type":"module","enabled":true,"loaded":true,"version":"1.0.3","author":"ShanFish","description":"提供获取系统内存、CPU、硬盘占用的接口","package":"ErisPulse-SystemStatus","has_config":false},{"name":"ServerStatusMonitor","type":"module","enabled":true,"loaded":true,"version":"1.1.1","author":"wsu2059q","description":"系统信息查询模块-平台模块","package":"ErisPulse-ServerStatusMonitor","has_config":false},{"name":"AdminControl","type":"module","enabled":true,"loaded":true,"version":"2.0.0","author":"wsu2059q","description":"ErisPulse 管理控制模块 - 提供框架管理和命令执行功能","package":"ErisPulse-AdminControl","has_config":false},{"name":"EmailForwarder","type":"module","enabled":true,"loaded":true,"version":"1.0.1","author":"wsu2059q","description":"监听邮件适配器并将邮件转发到其他平台的 ErisPulse 模块","package":"ErisPulse-EmailForwarder","has_config":false},{"name":"DFAFilter","type":"module","enabled":true,"loaded":true,"version":"2.0.0","author":"wsu2059q","description":"基于DFA算法的敏感词过滤模块，支持实时检测、自动替换和动态更新词库","package":"ErisPulse-DFAFilter","has_config":false},{"name":"GitHubWebhook","type":"module","enabled":true,"loaded":true,"version":"1.2.1","author":"wsu2059","description":"GitHub Webhook 聚合器模块，支持将 GitHub 事件转发到聊天平台","package":"ErisPulse-GitHubWebhook","has_config":false},{"name":"NekoCare","type":"module","enabled":true,"loaded":true,"version":"2.2.1","author":"wsu2059q, lin","description":"NekoCare - 虚拟猫猫养成模块","package":"ErisPulse-NekoCare","has_config":false},{"name":"InteractiveTest","type":"module","enabled":true,"loaded":true,"version":"1.0.0","author":"wsu2059q","description":"ErisPulse 交互式对话与 OneBot12 消息构建器功能测试模块，类似echo模块但功能更强大","package":"ErisPulse-InteractiveTest","has_config":false},{"name":"ChatSonar","type":"module","enabled":true,"loaded":true,"version":"1.2.5","author":"wsu2059q","description":"消息声呐 - 可视化群聊社交距离与岛屿群落","package":"ErisPulse-ChatSonar","has_config":false},{"name":"UniBind","type":"module","enabled":true,"loaded":true,"version":"1.0.0","author":"wsu2059q","description":"跨平台用户身份绑定模块，通过验证码关联不同平台的同一用户","package":"ErisPulse-UniBind","has_config":false},{"name":"BiliParser","type":"module","enabled":true,"loaded":true,"version":"1.1.1","author":"wsu2059q","description":"B站视频解析模块，自动解析消息中的B站视频链接并展示详细信息","package":"ErisPulse-BiliParser","has_config":false},{"name":"RssReader","type":"module","enabled":true,"loaded":true,"version":"1.1.2","author":"wsu2059q","description":"RSS订阅器模块——在聊天中订阅任意RSS/Atom源，自动推送更新","package":"ErisPulse-RssReader","has_config":false},{"name":"Raffle","type":"module","enabled":true,"loaded":true,"version":"1.0.1","author":"ErisPulse","description":"General raffle module with Dashboard visualization, keyword signup & draw animation","package":"ErisPulse-Raffle","has_config":false},{"name":"AdapterConfig","type":"module","enabled":true,"loaded":true,"version":"1.0.0","author":"ErisPulse","description":"Dashboard extension for visually configuring adapter parameters","package":"ErisPulse-AdapterConfig","has_config":false},{"name":"DashChat","type":"module","enabled":true,"loaded":true,"version":"1.0.0","author":"樱城の心","description":"跨平台实时消息收发模块，提供一个类即时通讯的聊天界面，支持用户在仪表盘内与各个平台进行对话","package":"ErisPulse-DashChat","has_config":false},{"name":"Echo","type":"module","enabled":true,"loaded":true,"version":"1.0.0","author":"樱城の心","description":"Echo - 回显消息内容，支持文本、图片等多种类型，支持引用回显","package":"ErisPulse-Echo","has_config":false},{"name":"MyServer","type":"module","enabled":true,"loaded":true,"version":"1.0.0","author":"樱城の心","description":"服务器管理模块 - 支持远程监控、WebSocket终端、Dashboard管理","package":"ErisPulse-MyServer","has_config":false},{"name":"CopyCat","type":"module","enabled":true,"loaded":true,"version":"1.0.1","author":"樱城の心","description":"复读机模块 - 检测群聊/私聊中连续重复消息并自动复读","package":"ErisPulse-CopyCat","has_config":false},{"name":"RateLimiter","type":"module","enabled":true,"loaded":true,"version":"1.0.0","author":"樱城の心","description":"ErisPulse message rate limiting module to prevent spam, supports fixed/sliding window, multi-dimensional limiting, and whitelist immunity","package":"ErisPulse-RateLimiter","has_config":false},{"name":"MsgCounter","type":"module","enabled":true,"loaded":true,"version":"1.1.0","author":"Future Tasks","description":"一个用于统计消息的模块，末日水系列机器人同款","package":"ErisPulse-MsgCounter","has_config":false},{"name":"Takumi","type":"module","enabled":true,"loaded":true,"version":"1.2.0","author":"ccd2s","description":"Use takumi-py to quickly render images.","package":"ErisPulse-Takumi","has_config":false}];
var _ADAPTERS_LIST = [{"name":"Yunhu","type":"adapter","enabled":true,"loaded":true,"version":"4.2.0","author":"wsu2059q","description":"ErisPulse Yunhu adapter — enterprise IM over WebSocket/Webhook","package":"ErisPulse-YunhuAdapter"},{"name":"OneBot11","type":"adapter","enabled":true,"loaded":true,"version":"4.1.2","author":"wsu2059q","description":"ErisPulse OneBot11 adapter — compatible with any OneBot v11 implementation","package":"ErisPulse-OneBot11Adapter"},{"name":"SnowLuma","type":"adapter","enabled":true,"loaded":true,"version":"0.3.2","author":"ErisPulse","description":"ErisPulse SnowLuma adapter — NTQQ hook, OneBot v11, NapCat compatible","package":"ErisPulse-SnowLumaAdapter","has_accounts":true},{"name":"OneBot12","type":"adapter","enabled":true,"loaded":true,"version":"4.0.1","author":"wsu2059q","description":"ErisPulse OneBot12 adapter — baseline protocol, multi-account & dual-mode","package":"ErisPulse-OneBot12Adapter"},{"name":"Telegram","type":"adapter","enabled":true,"loaded":true,"version":"4.1.0","author":"wsu2059q","description":"ErisPulse Telegram adapter — Bot API with multi-account & rich media","package":"ErisPulse-TelegramAdapter","has_config":true,"has_accounts":false},{"name":"Email","type":"adapter","enabled":true,"loaded":true,"version":"4.1.0","author":"wsu2059q","description":"ErisPulse Email adapter — turn any mailbox into a Bot","package":"ErisPulse-EmailAdapter"},{"name":"YunhuUser","type":"adapter","enabled":true,"loaded":true,"version":"4.0.0","author":"wsu2059q","description":"ErisPulse Yunhu-User adapter — driven by user-account protocol","package":"ErisPulse-YunhuUserAdapter"},{"name":"sandbox","type":"adapter","enabled":true,"loaded":true,"version":"4.0.2","author":"ErisPulse","description":"ErisPulse Sandbox adapter — test your Bot in a web UI, zero setup","package":"ErisPulse-SandboxAdapter"},{"name":"Kook","type":"adapter","enabled":true,"loaded":true,"version":"4.0.0","author":"ShanFish","description":"ErisPulse Kook adapter — messages, KMarkdown & cards","package":"ErisPulse-KookAdapter","has_config":true,"has_accounts":true},{"name":"Discord","type":"adapter","enabled":true,"loaded":true,"version":"4.1.0","author":"ErisPulse","description":"ErisPulse Discord adapter — Gateway WS + REST API v10","package":"ErisPulse-DiscordAdapter"},{"name":"WechatMp","type":"adapter","enabled":true,"loaded":true,"version":"4.0.0","author":"ErisPulse","description":"ErisPulse WeChat MP adapter — webhook callback + customer/template messages","package":"ErisPulse-WechatMpAdapter"},{"name":"Matrix","type":"adapter","enabled":true,"loaded":true,"version":"4.1.0","author":"wsu2059","description":"ErisPulse Matrix adapter — decentralized chat via long-polling sync","package":"ErisPulse-MatrixAdapter"},{"name":"QQBot","type":"adapter","enabled":true,"loaded":true,"version":"4.0.2","author":"wsu2059","description":"ErisPulse QQ Official Bot adapter — groups, DMs & channels","package":"ErisPulse-QQBotAdapter"},{"name":"Ideaura","type":"adapter","enabled":true,"loaded":true,"version":"4.0.1","author":"ErisPulse","description":"ErisPulse Ideaura (Allons) adapter — multi-scenario chat platform","package":"ErisPulse-Ideaura"},{"name":"Webhook","type":"adapter","enabled":true,"loaded":true,"version":"4.0.1","author":"ErisPulse","description":"ErisPulse Webhook adapter — a low-code HTTP bridge to any system","package":"ErisPulse-WebhookAdapter"},{"name":"Terminal","type":"adapter","enabled":true,"loaded":true,"version":"1.0.0","author":"ErisPulse","description":"ErisPulse Terminal adapter — the terminal is the chat, zero-config","package":"ErisPulse-TerminalAdapter"}];
var _FRAMEWORK_VERSIONS = ["2.12.2", "2.12.1", "2.12.0", "2.11.2", "2.11.1", "2.11.0", "2.10.3", "2.10.2", "2.10.1", "2.10.0", "2.9.1", "2.9.0", "2.7.0.dev5", "2.7.0.dev3", "2.7.0.dev0", "2.7.0", "2.6.3.dev0", "2.6.3", "2.6.2.dev1", "2.6.2", "2.6.1.dev0", "2.6.1", "2.6.0.dev1", "2.6.0.dev0", "2.6.0", "2.5.5", "2.5.4", "2.5.3", "2.5.2.dev4", "2.5.2.dev3", "2.5.2.dev2", "2.5.2.dev1", "2.5.2.dev0", "2.5.2", "2.5.1", "2.5.0.dev2", "2.5.0.dev1", "2.5.0.dev0", "2.5.0", "2.4.8", "2.4.7", "2.4.6.dev6", "2.4.6.dev5", "2.4.6.dev4", "2.4.6.dev3", "2.4.6.dev2", "2.4.6.dev1", "2.4.6.dev0", "2.4.6", "2.4.5.dev3", "2.4.5.dev2", "2.4.5.dev1", "2.4.5.dev0", "2.4.5", "2.4.4", "2.4.3.dev1", "2.4.3.dev0", "2.4.3", "2.4.2.dev1", "2.4.2.dev0", "2.4.2", "2.4.1"];

    // 内存占用按真实项目常见区间（50-100MB）动态浮动
    function _mockMem() {
        var rss = 55 + Math.random() * 45;
        return {
            rss_mb: +rss.toFixed(1),
            vms_mb: +(rss * 2.6 + Math.random() * 40).toFixed(1),
            cpu_percent: +(8 + Math.random() * 22).toFixed(1),
            system_percent: +(35 + Math.random() * 20).toFixed(1),
            system_total_gb: 16.0,
            system_available_gb: +(16 * (0.35 + Math.random() * 0.2)).toFixed(1),
            system_cpu_percent: +(8 + Math.random() * 18).toFixed(1),
            swap_percent: +(5 + Math.random() * 8).toFixed(1),
            swap_used_mb: +(200 + Math.random() * 300).toFixed(0)
        };
    }
    var API_MAP = {};

    function _json(data, delay) {
        delay = delay || _r(20, 80);
        return new Promise(function (resolve) {
            setTimeout(function () {
                var resp = new Response(JSON.stringify(data), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' }
                });
                resolve(resp);
            }, delay);
        });
    }

    API_MAP['/api/auth/status'] = function () {
        var tk = localStorage.getItem('__ep_tk__');
        return _json({ authenticated: !!tk });
    };

    API_MAP['/api/auth'] = function (opts) {
        try {
            var body = JSON.parse(opts.body);
            // 演示站点不做校验：任意非空令牌都能进入，免得访客被挡在登录页
            if (body.token && String(body.token).trim()) {
                return _json({ success: true });
            }
        } catch (e) { }
        return new Promise(function (resolve) {
            resolve(new Response(JSON.stringify({ success: false, error: 'Invalid token' }), { status: 401, headers: { 'Content-Type': 'application/json' } }));
        });
    };

    API_MAP['/api/status'] = function () {
        return _json({
            framework: { version: '2.12.2', python_version: '3.13.0' },
            dashboard_version: '2.7.3',
            adapters: {
                Yunhu: { status: 'started', bots: { bot_001: { status: 'online', last_active: NOW - 10, info: { user_name: 'YunhuBot', nickname: 'YunhuBot' } } } },
                OneBot11: { status: 'started', bots: { bot_001: { status: 'online', last_active: NOW - 120, info: { user_name: 'OneBot11', nickname: 'OneBot11' } } } },
                Telegram: { status: 'started', bots: { bot_001: { status: 'online', last_active: NOW - 30, info: { user_name: 'ErisPulseBot', nickname: 'ErisPulseBot' } } } },
                Discord: { status: 'started', bots: { bot_001: { status: 'online', last_active: NOW - 60, info: { user_name: 'ErisPulse#0001', nickname: 'ErisPulse' } } } },
                Kook: { status: 'stopped', bots: {} }
            },
            adapter_config_status: { Yunhu: 'ok', OneBot11: 'ok', Telegram: 'ok', Discord: 'incomplete', Kook: 'unconfigured' },
            modules: { Dashboard: true, HelpModule: true, Cron: true, Weather: false, Takumi: true, OpenAI: false }
        });
    };

    API_MAP['/api/system'] = function () {
        return _json({
            uptime_seconds: Math.floor(NOW - START_TIME),
            uptime_human: '3d 7h 42m',
            platform: 'Linux',
            platform_release: '6.1.0',
            platform_machine: 'x86_64',
            pid: 12345,
            memory: _mockMem(),
            process: { threads: 12, open_files: 42, cpu_user: 145.23, cpu_system: 38.67, read_bytes_mb: 89.2, write_bytes_mb: 34.7, connections: 8, listening: 2, created: START_TIME },
            event_counts: { message: 347, notice: 89, request: 23, meta: 156 },
            total_events: 615, disk: { used_gb: 128.6, total_gb: 476.9, percent: 27 }
        });
    };

    API_MAP['/api/adapters'] = function () {
        return _json({
            adapters: [
                { platform: 'Yunhu', enabled: true, running: true, config_status: 'ok', meta: { name: 'Yunhu', version: '1.2.0', description: '云湖适配器' }, bots: [{ bot_id: 'bot_001', status: 'online', last_active: NOW - 10, info: { user_name: 'YunhuBot' } }] },
                { platform: 'OneBot11', enabled: true, running: true, config_status: 'ok', meta: { name: 'OneBot11', version: '2.0.1', description: 'OneBot v11 适配器' }, bots: [{ bot_id: 'bot_001', status: 'online', last_active: NOW - 120, info: { user_name: 'OneBot11' } }] },
                { platform: 'Telegram', enabled: true, running: true, config_status: 'ok', meta: { name: 'Telegram', version: '1.0.5', description: 'Telegram 适配器' }, bots: [{ bot_id: 'bot_001', status: 'online', last_active: NOW - 30, info: { user_name: 'ErisPulseBot' } }] },
                { platform: 'Discord', enabled: true, running: true, config_status: 'incomplete', meta: { name: 'Discord', version: '0.9.2', description: 'Discord 适配器' }, bots: [{ bot_id: 'bot_001', status: 'online', last_active: NOW - 60, info: { user_name: 'ErisPulse#0001' } }] },
                { platform: 'Kook', enabled: false, running: false, config_status: 'unconfigured', meta: { name: 'Kook', version: '1.1.0', description: 'KOOK 适配器' }, bots: [] }
            ]
        });
    };

    API_MAP['/api/adapter-logos'] = function () {
        var logos = {
            Yunhu: 'res/adapter_logo/yunhu.png',
            OneBot11: 'res/adapter_logo/onebot.png',
            Telegram: 'res/adapter_logo/telegram.png',
            Discord: 'res/adapter_logo/discord.png',
            Kook: 'res/adapter_logo/kook.png',
            qq: 'res/adapter_logo/qq.png',
            websocket: 'res/adapter_logo/websocket.png',
            matrix: 'res/adapter_logo/matrix.png',
            mail: 'res/adapter_logo/mail.png',
            http: 'res/adapter_logo/http.png',
            github: 'res/adapter_logo/github.png',
            slack: 'res/adapter_logo/slack.png'
        };
        return _json({ logos: logos });
    };

    API_MAP['/api/modules'] = function () {
        var mods = _MODULES_LIST.concat(_ADAPTERS_LIST);
        mods.forEach(function (m) {
            if (m.name === 'Weather') { m.shadow = true; m.shadow_active = true; }
        });
        return _json({
            modules: mods,
            shadow_persist: true,
            shadows: [{ module: 'Weather', shadow_owner: 'Weather@shadow-1', diff_count: 3 }]
        });
    };

    API_MAP['/api/bots'] = function () {
        return _json({
            bots: [
                { bot_id: 'bot_001', platform: 'Yunhu', adapter_status: 'started', status: 'online', last_active: NOW - 10, info: { user_name: 'YunhuBot', nickname: 'YunhuBot' } },
                { bot_id: 'bot_002', platform: 'Yunhu', adapter_status: 'started', status: 'online', last_active: NOW - 120, info: { user_name: 'YunhuBot2', nickname: 'YunhuBot2' } },
                { bot_id: 'bot_001', platform: 'OneBot11', adapter_status: 'started', status: 'online', last_active: NOW - 120, info: { user_name: 'OneBot11', nickname: 'OneBot11' } },
                { bot_id: 'bot_001', platform: 'Telegram', adapter_status: 'started', status: 'online', last_active: NOW - 30, info: { user_name: 'ErisPulseBot', nickname: 'ErisPulseBot' } },
                { bot_id: 'bot_001', platform: 'Discord', adapter_status: 'started', status: 'online', last_active: NOW - 60, info: { user_name: 'ErisPulse#0001', nickname: 'ErisPulse' } },
                { bot_id: 'bot_001', platform: 'Kook', adapter_status: 'stopped', status: 'online', last_active: NOW - 300, info: { user_name: 'ErisBot', nickname: 'ErisBot' } }
            ]
        });
    };

    API_MAP['/api/events'] = function (opts, url) {
        var params = new URLSearchParams(url.split('?')[1] || '');
        var type = params.get('type') || '';
        var platform = params.get('platform') || '';
        var session = params.get('session') || '';
        var limit = parseInt(params.get('limit') || '100');
        var filtered = _mockEvents;
        if (type) filtered = filtered.filter(function (e) { return e.type === type; });
        if (platform) filtered = filtered.filter(function (e) { return e.platform === platform; });
        // 会话维度（收件箱「事件」标签）：口径同后端 _event_in_session
        if (session) filtered = filtered.filter(function (e) { return _eventInSession(e, session); });
        return _json({ events: filtered.slice(-limit), total: filtered.length, total_count: _mockEvents.length + 565 });
    };

    API_MAP['/api/events/clear'] = function () {
        _mockEvents = [];
        return _json({ success: true });
    };

    API_MAP['/api/logs'] = function (opts, url) {
        var params = new URLSearchParams(url.split('?')[1] || '');
        var module = params.get('module') || '';
        var levels = params.get('levels') || '';
        var level = params.get('level') || '';
        var search = params.get('search') || '';
        var limit = parseInt(params.get('limit') || '200');
        var logs = _genLogs(80);
        if (module) logs = logs.filter(function (l) { return l.module === module; });
        if (levels) {
            var levelSet = {};
            levels.split(',').forEach(function (lv) { levelSet[lv.trim().toUpperCase()] = true; });
            logs = logs.filter(function (l) { return levelSet[(l.level || '').toUpperCase()]; });
        }
        if (level) logs = logs.filter(function (l) { return l.level === level; });
        if (search) logs = logs.filter(function (l) { return l.message.toLowerCase().indexOf(search.toLowerCase()) !== -1; });
        return _json({ logs: logs.slice(0, limit), total: logs.length });
    };

    API_MAP['/api/logs/clear'] = function () { return _json({ success: true }); };

    API_MAP['/api/lifecycle'] = function (opts, url) {
        var params = new URLSearchParams(url.split('?')[1] || '');
        var source = params.get('source') || '';
        var items = _genLifecycle(30);
        if (source) items = items.filter(function (l) { return (l.source || '').indexOf(source) !== -1 || (l.event || '').indexOf(source) !== -1; });
        return _json({ events: items });
    };

    API_MAP['/api/lifecycle/clear'] = function () { return _json({ success: true }); };

    API_MAP['/api/performance'] = function () {
        // 形状对齐真实后端：{ system: _get_system_status(), websocket, lifecycle_counts }
        return _json({
            system: {
                uptime_seconds: Math.floor(NOW - START_TIME),
                uptime_human: '3d 7h 42m',
                platform: 'Linux',
                platform_release: '6.1.0',
                platform_machine: 'x86_64',
                pid: 12345,
                memory: _mockMem(),
                process: { threads: 12, open_files: 42, cpu_user: 145.23, cpu_system: 38.67, read_bytes_mb: 89.2, write_bytes_mb: 34.7, connections: 8, listening: 2, created: START_TIME },
                disk: { used_gb: 128.6, total_gb: 476.9, percent: 27 },
                event_counts: { message: 347, notice: 89, request: 23, meta: 156 },
                total_events: 615
            },
            websocket: { active_connections: 1, uptime_seconds: Math.floor(NOW - START_TIME), uptime_human: '3d 7h 42m' },
            lifecycle_counts: {}
        });
    };

    API_MAP['/api/health'] = function () {
        // 形状对齐真实后端 ApiObservability._api_health：{storage, adapters, modules, router, detail}
        return _json({
            storage: true,
            adapters: true,
            modules: true,
            router: true,
            detail: {
                storage: { backend: 'MockStorage' },
                adapters: { total: 3, started: 3, online_bots: 5 },
                modules: { loaded: 7 },
            },
        });
    };

    API_MAP['/api/audit'] = function () { return _json({ logs: _genAudit(20) }); };
    API_MAP['/api/audit/clear'] = function () { return _json({ success: true }); };

    var _mockDashCfg = { title: 'ErisPulse Dashboard', max_event_log: 500, token: '***', login_lockout_enabled: true, login_lockout_max_fails: 10, login_lockout_window: 60 };
    var _mockEpDashCfg = { default_mirror: '' };
    // 存储配置节：驱动 tab 的 backend 切换与参数保存写入此处
    var _mockEpStorage = {
        backend: 'sqlite', use_global_db: false,
        mysql: { host: '127.0.0.1', port: 3306, user: 'erispulse', password: '', database: 'erispulse', charset: 'utf8mb4', pool_min: 1, pool_max: 10 },
        postgres: { host: '127.0.0.1', port: 5432, user: 'erispulse', password: '', database: 'erispulse', pool_min: 1, pool_max: 10 }
    };
    // ErisPulse 配置节（框架/驱动保存写入此处，会话内持久）
    var _mockEpCfg = {
        server: { host: '0.0.0.0', port: 8000, auto_start: true, ssl_certfile: null, ssl_keyfile: null },
        logger: { level: 'INFO', format: 'rich', log_files: [], memory_limit: 1000 },
        storage: _mockEpStorage,
        event: { message: { ignore_self: true }, command: { prefix: '/', case_sensitive: true, allow_space_prefix: false, must_at_bot: false } },
        master: { users: {} },
        framework: { enable_lazy_loading: true, uninit_timeout: 30, strict_mode: 0 },
        i18n: { language: 'auto' }
    };
    function _mockConfig() {
        return {
            config: {
                Dashboard: _mockDashCfg,
                ErisPulse_Dashboard: _mockEpDashCfg,
                ErisPulse: _mockEpCfg
            }
        };
    }
    API_MAP['/api/config'] = function (opts) {
        if (opts && opts.method === 'PUT') {
            // 点分键写入（Dashboard.login_lockout_* / ErisPulse.* 等），token 不可经此修改
            try {
                var b = JSON.parse(opts.body || '{}');
                if (b && b.key && String(b.key).indexOf('Dashboard.') === 0) {
                    var k = String(b.key).split('.').slice(1).join('.');
                    if (k && k !== 'token') _mockDashCfg[k] = b.value;
                }
                // 首次设置向导：默认镜像源（后端 PipOps 安装/升级回落用）
                if (b && b.key === 'ErisPulse_Dashboard.default_mirror') {
                    _mockEpDashCfg.default_mirror = String(b.value || '');
                }
                // 框架配置保存：点分键落进 ErisPulse 节（掩码视为未修改）
                if (b && b.key && String(b.key).indexOf('ErisPulse.') === 0 && b.value !== '******' && b.value !== '***') {
                    var parts = String(b.key).split('.').slice(1);
                    var node = _mockEpCfg;
                    for (var i = 0; i < parts.length - 1; i++) {
                        if (!node[parts[i]] || typeof node[parts[i]] !== 'object') node[parts[i]] = {};
                        node = node[parts[i]];
                    }
                    node[parts[parts.length - 1]] = b.value;
                }
            } catch (e) {}
            return _json({ success: true });
        }
        return _json(_mockConfig());
    };

    // 框架节声明式 schema（与 SDK FrameworkConfig get_config_schema 同形状）
    API_MAP['/api/framework/schema'] = function () {
        return _json({
            success: true,
            schema: { fields: {
                enable_lazy_loading: { type: 'boolean', widget: 'switch', default: true, description: '模块懒加载（按需加载）', order: 1 },
                plugins_dir: { type: 'string', default: 'plugins', description: '本地插件文件夹（相对项目根目录）', order: 2 },
                uninit_timeout: { type: 'integer', default: 30, description: '优雅关闭总超时（秒），0 表示不设超时', order: 3 },
                strict_mode: { type: 'integer', widget: 'select', options: [0, 1, 2], default: 0, description: '严格模式：0=宽松 / 1=跳过不合规组件 / 2=致命', order: 4 },
                handler_max_concurrency: { type: 'integer', default: 64, description: '事件处理器最大并发数（0 无限制）', order: 5 },
                proactive_gc_interval: { type: 'integer', default: 300, description: '主动 GC 间隔（秒），0 禁用', order: 6 },
                offline_bot_expiry: { type: 'integer', default: 3600, description: '离线 Bot 过期时间（秒），0 不过期', order: 7 }
            }, groups: [] },
            defaults: { enable_lazy_loading: true, plugins_dir: 'plugins', uninit_timeout: 30, strict_mode: 0, handler_max_concurrency: 64, proactive_gc_interval: 300, offline_bot_expiry: 3600 }
        });
    };

    API_MAP['/api/config/delete'] = function () { return _json({ success: true, deleted: true }); };

    // 驱动注册表（类目分组）：storage 可用，client/server 预留空态；
    // 已注册驱动带声明式 mock schema（与 SDK get_config_schema 同形状），
    // 未安装驱动 schema 置 null 走前端旧 SDK 兜底；驱动包安装后 registered 翻真
    var _mockDrvSchemas = {
        sqlite: { fields: {
            journal_mode: { type: 'string', widget: 'select', options: ['WAL', 'DELETE', 'TRUNCATE', 'PERSIST', 'MEMORY', 'OFF'], default: 'WAL', description: '日志模式（WAL 支持并发读写）', order: 1 },
            synchronous_mode: { type: 'string', widget: 'select', options: ['FULL', 'NORMAL', 'OFF'], default: 'NORMAL', description: '同步级别（NORMAL 兼顾速度与安全）', order: 2 },
            busy_timeout: { type: 'integer', default: 5000, description: '锁等待超时（毫秒）', order: 3 }
        }, groups: [] },
        mysql: { fields: {
            host: { type: 'string', default: '127.0.0.1', description: 'MySQL 主机', order: 1 },
            port: { type: 'integer', default: 3306, description: 'MySQL 端口', order: 2 },
            user: { type: 'string', default: 'erispulse', description: 'MySQL 用户名', order: 3 },
            password: { type: 'string', secret: true, default: '', description: 'MySQL 密码', order: 4 },
            database: { type: 'string', default: 'erispulse', description: 'MySQL 数据库名', order: 5 },
            charset: { type: 'string', default: 'utf8mb4', description: 'MySQL 字符集', order: 6 },
            pool_min: { type: 'integer', default: 1, description: '连接池最小连接数', order: 7 },
            pool_max: { type: 'integer', default: 10, description: '连接池最大连接数', order: 8 }
        }, groups: [] },
        postgres: { fields: {
            host: { type: 'string', default: '127.0.0.1', description: 'PostgreSQL 主机', order: 1 },
            port: { type: 'integer', default: 5432, description: 'PostgreSQL 端口', order: 2 },
            user: { type: 'string', default: 'erispulse', description: 'PostgreSQL 用户名', order: 3 },
            password: { type: 'string', secret: true, default: '', description: 'PostgreSQL 密码', order: 4 },
            database: { type: 'string', default: 'erispulse', description: 'PostgreSQL 数据库名', order: 5 },
            pool_min: { type: 'integer', default: 1, description: '连接池最小连接数', order: 6 },
            pool_max: { type: 'integer', default: 10, description: '连接池最大连接数', order: 7 }
        }, groups: [] }
    };
    API_MAP['/api/drivers'] = function () {
        var drvPkgs = { mysql: 'ErisPulse-Storage-MySQL', postgres: 'ErisPulse-Storage-Postgres' };
        var drivers = ['sqlite', 'mysql', 'postgres'].sort().map(function (name) {
            var pkg = drvPkgs[name] || 'erispulse';
            var registered = name === 'sqlite' || !!_mockDrvPkgs[pkg];
            return {
                name: name,
                schema: registered ? _mockDrvSchemas[name] : null,
                values: name === 'sqlite' ? {} : (_mockEpStorage[name] || {}),
                active: name === (_mockEpStorage.backend || 'sqlite'),
                registered: registered,
                packages: registered ? [] : [pkg],
                package: pkg
            };
        });
        return _json({
            success: true,
            backend: _mockEpStorage.backend || 'sqlite',
            use_global_db: !!_mockEpStorage.use_global_db,
            categories: {
                storage: { drivers: drivers },
                client: { drivers: [] },
                server: { drivers: [] }
            }
        });
    };
    API_MAP['/api/drivers/config'] = function (opts) {
        try {
            var b = JSON.parse((opts && opts.body) || '{}');
            var parts = String(b.key || '').split('.');
            if (parts[0] === 'ErisPulse' && parts[1] === 'storage' && parts.length >= 3) {
                if (parts.length === 3) {
                    _mockEpStorage[parts[2]] = b.value;
                } else {
                    var sec = _mockEpStorage[parts[2]] || {};
                    sec[parts.slice(3).join('.')] = b.value;
                    _mockEpStorage[parts[2]] = sec;
                }
            }
        } catch (e) {}
        return _json({ success: true });
    };
    // 外部 CLI 命令：安装 DemoCli 后出现注册命令，否则空态
    API_MAP['/api/cli/commands'] = function () {
        var commands = [];
        if (_mockDrvPkgs['ErisPulse-DemoCli']) {
            commands.push({
                name: 'demo',
                description: 'Demo CLI extension — scaffold & diagnostics | 演示 CLI 扩展——脚手架与诊断',
                aliases: ['dm'],
                category: 'misc',
                package: 'ErisPulse-DemoCli',
                url: 'https://pypi.org/project/ErisPulse-DemoCli/',
                repository: 'https://github.com/ErisPulse/ErisPulse-CliTemplate'
            });
        }
        return _json({ success: true, commands: commands });
    };

    API_MAP['/api/config/source'] = function () {
        return _json({ content: '# ErisPulse Configuration\n[ErisPulse.server]\nhost = "0.0.0.0"\nport = 8000\nauto_start = true\n\n[ErisPulse.logger]\nlevel = "INFO"\nformat = "rich"\nmemory_limit = 1000\n\n[ErisPulse.event.command]\nprefix = "/"\ncase_sensitive = true\nallow_space_prefix = false\nmust_at_bot = false\n\n[Dashboard]\ntitle = "ErisPulse Dashboard"\nmax_event_log = 500\n' });
    };


    API_MAP['/api/storage'] = function (opts) {
        if (opts && opts.method === 'POST') return _json({ success: true });
        return _json({
            storage: {
                '__ep_events__': '[{"type":"message","platform":"qq"}]',
                '__ep_audit__': '[]',
                '__ep_command_rules__': '{}',
                'custom_data': '{"key":"value"}'
            }
        });
    };

    API_MAP['/api/storage/delete'] = function () { return _json({ success: true }); };

    API_MAP['/api/store/remote'] = function () {
        return _json({
            packages: {
                modules: STORE_DATA.modules,
                adapters: STORE_DATA.adapters,
                drivers: STORE_DATA.drivers,
                clis: STORE_DATA.clis
            },
            installed_versions: _installedVersions
        });
    };

    API_MAP['/api/store/install'] = function (opts) {
        var packages = [];
        try { packages = JSON.parse(opts.body).packages || []; } catch (e) { }
        packages.forEach(function (p) {
            var ver = '1.0.0';
            ['modules', 'adapters', 'drivers', 'clis'].forEach(function (kind) {
                var g = STORE_DATA[kind] || {};
                for (var k in g) if (g[k].package === p) ver = g[k].version || ver;
            });
            _mockDrvPkgs[p] = ver;
        });
        var taskId = 'mock_task_' + _r(1000, 9999);
        // 与真实后端一致推送 install_progress，驱动/CLI 安装引导链路可演示
        setTimeout(function () { window._mockEmitInstall(taskId, packages); }, 300);
        return _json({ success: true, task_id: taskId });
    };
    API_MAP['/api/store/upload'] = function () { return _json({ success: true, task_id: 'mock_upload_' + _r(1000, 9999) }); };
    API_MAP['/api/store/install/status'] = function () { return _json({ status: 'success' }); };
    API_MAP['/api/store/package/detail'] = function () { return _json({ name: 'Demo Package', version: '1.0.0', description: 'Demo package detail', dependencies: [], versions: ['1.0.0', '0.9.0'] }); };

    var _mockDrvPkgs = {};  // name -> version：演示存储驱动安装闭环（安装后进入已装列表）
    API_MAP['/api/packages'] = function () {
        var list = [
            { name: 'erispulse', version: '2.12.2', summary: 'ErisPulse framework core', type: 'library', package: 'erispulse' },
            { name: 'ErisPulse-Dashboard', version: '2.8.6', summary: 'Web admin dashboard', type: 'module', package: 'ErisPulse-Dashboard' }
        ];
        for (var n in _mockDrvPkgs) {
            var ptype = 'driver';
            var kindType = { modules: 'module', adapters: 'adapter', drivers: 'driver', clis: 'cli' };
            for (var kd in kindType) {
                var g = STORE_DATA[kd] || {};
                for (var k in g) if (g[k].package === n) ptype = kindType[kd];
            }
            var entry = { name: n, version: _mockDrvPkgs[n], summary: ptype === 'driver' ? 'Storage driver (demo)' : 'Demo package', type: ptype, package: n };
            entry['is_' + ptype] = true;
            list.push(entry);
        }
        return _json({ packages: list, total: list.length });
    };

    API_MAP['/api/packages/updates'] = function () {
        return _json({
            updates: []
        });
    };

    API_MAP['/api/packages/upgrade'] = function (opts) {
        var packages = [];
        try { packages = JSON.parse(opts.body).packages || []; } catch (e) { }
        var taskId = 'mock_upgrade_' + _r(1000, 9999);
        setTimeout(function () { window._mockEmitInstall(taskId, packages); }, 200);
        return _json({ success: true, task_id: taskId });
    };
    API_MAP['/api/packages/install'] = function (opts) {
        var packages = [];
        try { packages = JSON.parse(opts.body).packages || []; } catch (e) { }
        packages.forEach(function (p) { _mockDrvPkgs[p] = '1.0.0'; });
        var taskId = 'mock_install_' + _r(1000, 9999);
        setTimeout(function () { window._mockEmitInstall(taskId, packages); }, 300);
        return _json({ success: true, task_id: taskId });
    };
    API_MAP['/api/packages/uninstall'] = function () { return _json({ success: true }); };

    // Git 仓库安装：已装记录 + 远端更新状态 + 升级任务
    var _mockGitPkgs = [
        {
            name: 'git+https://github.com/ErisPulse/erispulse-module-demo.git',
            git_url: 'git+https://github.com/ErisPulse/erispulse-module-demo.git',
            installed_version: '3da5412abcde',
            installed_at: Date.now() / 1000 - 86400 * 3
        }
    ];
    // 外观配置（设置-外观 与 全局外观同步）
    API_MAP['/api/appearance/upload'] = function () { return _json({ success: true, url: '/Dashboard/static/res/appearance/demo-bg.png' }); };
    // SDK 能力探测：demo 全量开启，功能入口全亮
    API_MAP['/api/capabilities'] = function () {
        return _json({ capabilities: {
            ssl_reload: true, config_get_all: true, config_delete: true, adapter_meta: true,
            adapter_connection: true, dump_state: true, connections: true, transcript: true,
            module_shadow: true, module_commands: true, storage_tables: true, i18n_sync: true
        } });
    };
    API_MAP['/api/diagnostics'] = function () {
        return _json({ framework: { version: '2.12.2', python_version: '3.13.18' }, adapters: {}, modules: {}, sdk_state: { ok: true }, audit_recent: [], timestamp: Date.now() / 1000 });
    };
    API_MAP['/api/connections'] = function () {
        return _json({ supported: true, connections: [
            { id: 'conn_1', namespace: 'yunhu', owner: 'Adapter', kind: 'websocket', meta: {} },
            { id: 'conn_2', namespace: 'email', owner: 'Adapter', kind: 'polling', meta: {} }
        ], stats: { total: 2, active: 2 } });
    };
    API_MAP['/api/connections/close'] = function () { return _json({ success: true }); };
    API_MAP['/api/storage/tables'] = function () {
        return _json({ backend: 'sqlite', tables: [
            { name: 'kv', rows: 128, builtin: true },
            { name: 'events', rows: 512, builtin: false }
        ], total: 2 });
    };
    API_MAP['/api/storage/table'] = function (opts, url) {
        return _json({ columns: ['key', 'value'], rows: [], total: 0, page: 1, size: 20 });
    };
    API_MAP['/api/storage/table/clear'] = function () { return _json({ success: true }); };
    API_MAP['/api/security/keys'] = function () {
        return _json({ keys: [
            { id: 'main', name: '主令牌', role: 'admin', enabled: true, value_masked: 'epk_0M****bw', pages: null },
            { id: 'key_viewer', name: '只读密钥', role: 'viewer', enabled: true, value_masked: 'epk_9X****Aq', pages: ['dashboard', 'bots'] }
        ] });
    };
    // ── 会话收件箱：会话键 platform:detail_type:target_id ──
    var _trBots = { SnowLuma: ['bot_001', 'bot_002'], Yunhu: ['bot_001', 'bot_002'], Telegram: ['bot_001'], Discord: ['bot_001'] };
    var _trDefs = [
        { platform: 'SnowLuma', detail_type: 'group', target_id: '630821131', users: ['小雪', '阿澈', 'Luna', '逐风'], texts: ['今晚开黑吗', '/weather 上海', '哈哈哈哈哈', '有人看过新番吗', '/help', '这个机器人怎么用'] },
        { platform: 'SnowLuma', detail_type: 'private', target_id: '2954130853', users: ['星野'], texts: ['/status', '在吗', '帮我查一下天气'] },
        { platform: 'Yunhu', detail_type: 'group', target_id: '8352726193824123', users: ['樱井', 'Mochi', '凯'], texts: ['周报记得交', '/echo hi', '收到', '明天几点开会'] },
        { platform: 'Telegram', detail_type: 'private', target_id: '6012345678', users: ['Alex'], texts: ['hello bot', '/ping'] },
        { platform: 'Discord', detail_type: 'channel', target_id: '112233445566778899', users: ['kaede', 'rin'], texts: ['anyone here?', '/help'] }
    ];
    function _trNow() { return NOW; }
    function _trMid(i) { return 'message:mid:' + ('0000000000000000' + (i * 7919 + 1234567).toString(16)).slice(-16); }
    function _trKey(def) { return def.platform + ':' + def.detail_type + ':' + def.target_id; }
    var _trMsgs = {};
    _trDefs.forEach(function (def, si) {
        var arr = [];
        var n = 6 + si * 2;
        for (var i = 0; i < n; i++) {
            var isBot = i % 3 === 2;
            var bot = _trBots[def.platform][i % _trBots[def.platform].length];
            arr.push({
                session_key: _trKey(def),
                event_id: 'evt_01J8Z3K4M5P6Q7R8S9T0U1V2WX' + si + i,
                role: isBot ? 'bot' : 'user',
                sender: isBot ? bot : 'user_' + ((i * 37 + si * 11) % 900 + 100),
                text: isBot ? '已收到：' + def.texts[i % def.texts.length] : def.texts[i % def.texts.length],
                meta: Object.assign(
                    { nickname: isBot ? def.platform + 'Bot' : def.users[i % def.users.length], self_id: bot, message_id: _trMid(i + si * 10) },
                    // 第 2 条消息演示媒体描述渲染（框架 meta.media 约定）
                    i === 1
                        ? { media: [{ type: 'image', url: 'res/adapter_logo/onebot.png', name: 'demo.png' }] }
                        : i === 2
                          ? { media: [{ type: 'image', file_id: 'fid_demo_' + si, name: 'via-file-id.png' }] }
                          : {}
                ),
                ts: NOW - (n - i) * 421
            });
        }
        _trMsgs[_trKey(def)] = arr;
        // 会话事件（收件箱「事件」标签）：入站消息 + 群成员变动 + 心跳
        var targetField = def.detail_type === 'private' ? 'user_id' : (def.detail_type === 'channel' ? 'channel_id' : 'group_id');
        [
            { type: 'message', detail_type: def.detail_type, alt_message: def.texts[0], offset: 3600 },
            { type: 'notice', detail_type: 'group_member_increase', alt_message: 'group_member_increase', offset: 1800 },
            { type: 'meta', detail_type: 'heartbeat', alt_message: 'heartbeat', offset: 60 }
        ].forEach(function (spec) {
            var ev = { id: 'evt_' + _r(10000, 99999), time: NOW - spec.offset, type: spec.type, detail_type: spec.detail_type, platform: def.platform, sub_type: '', self_id: _trBots[def.platform][0], user_id: def.users.length ? 'user_' + ((si * 53) % 900 + 100) : '', group_id: '', alt_message: spec.alt_message };
            if (spec.type !== 'meta') ev[targetField] = def.target_id;
            _mockEvents.push(ev);
        });
    });
    _mockEvents.sort(function (a, b) { return a.time - b.time; });
    function _eventInSession(e, session) {
        var s = String(session || ''), a = s.indexOf(':'), b = s.indexOf(':', a + 1);
        if (a < 0 || b < 0) return false;
        var platform = s.slice(0, a), dt = s.slice(a + 1, b).toLowerCase(), target = s.slice(b + 1);
        if (String(e.platform || '') !== platform) return false;
        if (dt === 'private' || dt === 'user') return String(e.user_id || '') === target;
        return target === String(e.group_id || '') || target === String(e.channel_id || '');
    }
    function _qs(url, key, dflt) {
        var v = new URLSearchParams(url.split('?')[1] || '').get(key);
        return v == null ? dflt : v;
    }
    API_MAP['/api/transcript'] = function (opts, url) {
        var session = _qs(url, 'session', '');
        var n = parseInt(_qs(url, 'n', '100'), 10);
        var msgs = _trMsgs[session] || [];
        return _json({ supported: true, session: session, n: n, messages: msgs.slice(-n) });
    };
    API_MAP['/api/transcript/info'] = function () { return _json({ supported: true, enabled: true, max_per_session: 200, ttl_hours: 24, overridden: false }); };
    var _trNames = {};
    _trDefs.forEach(function (def, i) { _trNames[_trKey(def)] = ['深夜开黑群', '星野', '周报群', 'Alex', '闲聊频道'][i] || ''; });
    API_MAP['/api/transcript/names'] = function (opts, url) {
        var keys = (_qs(url, 'sessions', '') || '').split(',').filter(Boolean);
        var out = {};
        keys.forEach(function (k) { if (_trNames[k]) out[k] = _trNames[k]; });
        return _json({ names: out });
    };
    API_MAP['/api/transcript/retention'] = function () { return _json({ supported: true, retention: { max_per_session: 200, ttl_hours: 24 } }); };
    API_MAP['/api/transcript/sessions'] = function (opts, url) {
        var hours = parseFloat(_qs(url, 'hours', '24'));
        var q = (_qs(url, 'q', '') || '').toLowerCase();
        var sessions = _trDefs.map(function (def) {
            var msgs = _trMsgs[_trKey(def)];
            var last = msgs[msgs.length - 1] || {};
            var item = { session_key: _trKey(def), platform: def.platform, detail_type: def.detail_type, target_id: def.target_id, count: msgs.length, last_ts: last.ts || 0, summary: last.text || '', last_role: last.role || '' };
            if (q) {
                item.matches = msgs.filter(function (m) {
                    var mid = (m.meta && m.meta.message_id) || '';
                    return (m.event_id + ' ' + mid + ' ' + (m.text || '')).toLowerCase().indexOf(q) !== -1;
                }).slice(0, 20).map(function (m) {
                    return { event_id: m.event_id, message_id: (m.meta && m.meta.message_id) || '', ts: m.ts, preview: m.text || '' };
                });
            }
            return item;
        }).filter(function (s) { return s.last_ts >= NOW - hours * 3600; });
        return _json({ supported: true, hours: hours, sessions: sessions });
    };
    API_MAP['/api/transcript/trace'] = function (opts, url) {
        var trace = _qs(url, 'trace_id', '');
        var hits = [];
        Object.keys(_trMsgs).forEach(function (key) {
            var msgs = _trMsgs[key];
            msgs.forEach(function (m, i) {
                if (m.event_id === trace) hits = hits.concat(msgs.slice(i, i + 2));
            });
        });
        return _json({ supported: true, trace_id: trace, messages: hits });
    };
    API_MAP['/api/transcript/clear'] = function (opts) {
        var b = {}; try { b = JSON.parse((opts && opts.body) || '{}'); } catch (e) {}
        var removed = (_trMsgs[b.session] || []).length;
        _trMsgs[b.session] = [];
        return _json({ success: true, removed: removed });
    };
    // ── 出站 DSL：标准发送方法 + 标准动作 ──
    var _dslSendMethods = [
        { name: 'Text', standard: true, args: [{ name: 'text', type: 'string', required: true }] },
        { name: 'Image', standard: true, args: [{ name: 'file', type: 'string', required: true }] },
        { name: 'Voice', standard: true, args: [{ name: 'file', type: 'string', required: true }] },
        { name: 'Video', standard: true, args: [{ name: 'file', type: 'string', required: true }] },
        { name: 'File', standard: true, args: [{ name: 'file', type: 'string', required: true }, { name: 'filename', type: 'string', required: false }] },
        { name: 'Location', standard: true, args: [{ name: 'latitude', type: 'number', required: true }, { name: 'longitude', type: 'number', required: true }, { name: 'title', type: 'string', required: false, default: '' }, { name: 'content', type: 'string', required: false, default: '' }] },
        { name: 'Raw_ob12', standard: true, args: [{ name: 'message', type: 'json', required: true }] }
    ];
    var _dslYunhuSends = _dslSendMethods.concat([
        { name: 'Stream', standard: false, args: [
            { name: 'content_type', type: 'string', required: true },
            { name: 'content_generator', type: 'stream', required: true }
        ] }
    ]);
    var _dslApiActions = [
        { name: 'get_self_info', group: 'user', danger: false, args: [] },
        { name: 'get_user_info', group: 'user', danger: false, args: [{ name: 'user_id', type: 'string', required: true }] },
        { name: 'get_friend_list', group: 'user', danger: false, args: [] },
        { name: 'get_group_info', group: 'group', danger: false, args: [{ name: 'group_id', type: 'string', required: true }] },
        { name: 'get_group_list', group: 'group', danger: false, args: [] },
        { name: 'get_group_member_info', group: 'group', danger: false, args: [{ name: 'group_id', type: 'string', required: true }, { name: 'user_id', type: 'string', required: true }] },
        { name: 'get_group_member_list', group: 'group', danger: false, args: [{ name: 'group_id', type: 'string', required: true }] },
        { name: 'set_group_name', group: 'group', danger: true, args: [{ name: 'group_id', type: 'string', required: true }, { name: 'group_name', type: 'string', required: true }] },
        { name: 'leave_group', group: 'group', danger: true, args: [{ name: 'group_id', type: 'string', required: true }] },
        { name: 'get_guild_info', group: 'guild', danger: false, args: [{ name: 'guild_id', type: 'string', required: true }] },
        { name: 'get_guild_list', group: 'guild', danger: false, args: [] },
        { name: 'get_guild_member_list', group: 'guild', danger: false, args: [{ name: 'guild_id', type: 'string', required: true }] },
        { name: 'leave_guild', group: 'guild', danger: true, args: [{ name: 'guild_id', type: 'string', required: true }] },
        { name: 'get_channel_info', group: 'channel', danger: false, args: [{ name: 'guild_id', type: 'string', required: true }, { name: 'channel_id', type: 'string', required: true }] },
        { name: 'get_channel_list', group: 'channel', danger: false, args: [{ name: 'guild_id', type: 'string', required: true }, { name: 'joined_only', type: 'boolean', required: false, default: false }] },
        { name: 'get_channel_member_list', group: 'channel', danger: false, args: [{ name: 'guild_id', type: 'string', required: true }, { name: 'channel_id', type: 'string', required: true }] },
        { name: 'leave_channel', group: 'channel', danger: true, args: [{ name: 'guild_id', type: 'string', required: true }, { name: 'channel_id', type: 'string', required: true }] },
        { name: 'delete_message', group: 'message', danger: true, args: [{ name: 'message_id', type: 'string', required: true }] },
        { name: 'get_status', group: 'meta', danger: false, args: [] },
        { name: 'get_version', group: 'meta', danger: false, args: [] },
        { name: 'get_supported_actions', group: 'meta', danger: false, args: [] },
        { name: 'get_latest_events', group: 'meta', danger: false, args: [{ name: 'limit', type: 'number', required: false, default: 0 }, { name: 'timeout', type: 'number', required: false, default: 0 }] }
    ];
    var _dslAccounts = {
        SnowLuma: [{ name: 'default', enabled: true }, { name: 'backup', enabled: false }],
        Yunhu: [{ name: 'bot_001', enabled: true }, { name: 'bot_002', enabled: true }],
        Telegram: [{ name: 'bot_001', enabled: true }],
        Discord: [{ name: 'bot_001', enabled: true }]
    };
    function _dslErr(status, data) {
        return new Promise(function (resolve) {
            resolve(new Response(JSON.stringify(data), { status: status, headers: { 'Content-Type': 'application/json' } }));
        });
    }
    API_MAP['/api/dsl/capabilities'] = function (opts, url) {
        var platform = _qs(url, 'platform', '');
        var accounts = _dslAccounts[platform] || [];
        var sends = _dslSendMethods.slice();
        if (platform === 'Telegram') sends.push({ name: 'Sticker', standard: false, args: [{ name: 'file_id', type: 'string', required: true }] });
        if (platform === 'Yunhu') sends = _dslYunhuSends;
        return _json({
            platform: platform,
            available: !platform || accounts.length > 0,
            running: platform !== 'Kook',
            accounts: accounts,
            send_methods: accounts.length || !platform ? sends : [],
            api_actions: accounts.length || !platform ? _dslApiActions : []
        });
    };
    API_MAP['/api/dsl/file'] = function (opts, url) {
        var fid = _qs(url, 'file_id', '');
        if (!fid) return _json({ success: false, error: 'file_id required' });
        return _json({ success: true, file_id: fid, name: 'demo.png', url: 'res/adapter_logo/onebot.png', path: '' });
    };
    API_MAP['/api/dsl/upload'] = function () {
        return _json({ success: true, path: '/tmp/erispulse-dashboard-uploads/demo-' + _r(1000, 9999) + '.bin', name: 'demo.bin', size: 1024, mime: 'application/octet-stream' });
    };
    API_MAP['/api/dsl/send'] = function (opts) {
        var b = {}; try { b = JSON.parse((opts && opts.body) || '{}'); } catch (e) {}
        var session = String(b.session || ''), method = String(b.method || 'Text');
        var parts = session.split(':');
        if (parts.length !== 3 || !parts[2]) return _dslErr(400, { error: 'invalid session (expect platform:detail_type:target_id)', session: session });
        if (!_dslAccounts[parts[0]]) return _dslErr(404, { error: 'adapter not available', platform: parts[0] });
        var known = _dslSendMethods.map(function (m) { return m.name; }).concat(parts[0] === 'Telegram' ? ['Sticker'] : []);
        if (known.indexOf(method) < 0) return _dslErr(400, { error: 'unsupported send method: ' + method, method: method });
        var args = b.args || {};
        if (method === 'Text' && !args.text) return _dslErr(400, { error: 'missing required argument(s): text', method: method });
        var account = b.account_id || (_dslAccounts[parts[0]][0] || {}).name || '';
        var mid = _trMid(Date.now() % 100000);
        var list = _trMsgs[session] = _trMsgs[session] || [];
        list.push({ session_key: session, event_id: 'evt_out_' + _r(10000, 99999), role: 'bot', sender: account, text: method === 'Text' ? args.text : '[' + method + ']', meta: { self_id: account, message_id: mid, module: 'Dashboard' }, ts: Date.now() / 1000 });
        return _json({ success: true, session: session, method: method, result: { status: 'ok', retcode: 0, data: null, message_id: mid, message: '' } });
    };
    API_MAP['/api/dsl/api'] = function (opts) {
        var b = {}; try { b = JSON.parse((opts && opts.body) || '{}'); } catch (e) {}
        var platform = String(b.platform || ''), action = String(b.action || ''), params = b.params || {};
        if (!platform || !action) return _dslErr(400, { error: 'platform and action are required' });
        if (!_dslAccounts[platform]) return _dslErr(404, { error: 'adapter not available', platform: platform });
        var data = {};
        switch (action) {
            case 'get_self_info': data = { user_id: 'bot_001', user_name: platform + 'Bot', user_displayname: platform + ' Bot' }; break;
            case 'get_user_info': data = { user_id: params.user_id, user_name: '小雪', user_displayname: '小雪', user_remark: '' }; break;
            case 'get_friend_list': data = [{ user_id: 'user_101', user_name: '星野' }, { user_id: 'user_202', user_name: 'Luna' }]; break;
            case 'get_group_info': data = { group_id: params.group_id, group_name: '深夜开黑群', member_count: 128, max_member_count: 500 }; break;
            case 'get_group_list': data = [{ group_id: '630821131', group_name: '深夜开黑群', member_count: 128 }, { group_id: '8352726193824123', group_name: '周报群', member_count: 12 }]; break;
            case 'get_group_member_info': data = { user_id: params.user_id, user_name: '小雪', user_displayname: '小雪' }; break;
            case 'get_group_member_list': data = [{ user_id: 'user_101', user_name: '小雪', user_displayname: '小雪' }]; break;
            case 'get_status': data = { good: true, bots: [{ self: { platform: platform, user_id: 'bot_001' }, online: true }] }; break;
            case 'get_version': data = { impl: 'ErisPulse-' + platform, version: '4.2.0', onebot_version: '12' }; break;
            case 'get_supported_actions': data = _dslApiActions.map(function (a) { return a.name; }); break;
            default: data = { action: action, params: params };
        }
        return _json({ success: true, platform: platform, action: action, result: { status: 'ok', retcode: 0, data: data, message_id: '', message: '' } });
    };
    API_MAP['/api/ownership'] = function () { return _json({ supported: true, owners: [], orphans: [] }); };

    API_MAP['/api/packages/git'] = function () {
        return _json({
            packages: _mockGitPkgs,
            updates: [
                {
                    name: _mockGitPkgs[0].name,
                    current: _mockGitPkgs[0].installed_version,
                    latest: '9f81c02fedba',
                    source: 'git',
                    git_url: _mockGitPkgs[0].git_url
                }
            ]
        });
    };
    var _mockGitAuto = { auto_check: true, auto_upgrade: false, interval: 6, last_check: Date.now() / 1000 - 3600 };
    API_MAP['/api/packages/git-auto'] = function (opts) {
        var b = {};
        try { b = JSON.parse((opts && opts.body) || '{}'); } catch (e) { }
        if (opts && String(opts.method || 'GET').toUpperCase() === 'POST') {
            if ('auto_check' in b) _mockGitAuto.auto_check = !!b.auto_check;
            if ('auto_upgrade' in b) _mockGitAuto.auto_upgrade = !!b.auto_upgrade;
            if ('interval' in b) _mockGitAuto.interval = parseInt(b.interval, 10) || _mockGitAuto.interval;
            _mockGitAuto.last_check = Date.now() / 1000;
            return _json(Object.assign({ success: true }, _mockGitAuto));
        }
        return _json(_mockGitAuto);
    };
    // 自动备份：内存态模拟（文件名为假数据）
    var _mockAutoBackup = { enabled: true, interval_hours: 24, keep: 7, dir: '/opt/erispulse/data/backups', last_backup: Date.now() / 1000 - 86400, last_error: '', files: [
        { name: 'erispulse-backup-20261201-040000.json', size: 48213, mtime: Date.now() / 1000 - 86400 },
        { name: 'erispulse-backup-20261130-040000.json', size: 47980, mtime: Date.now() / 1000 - 86400 * 2 }
    ] };
    function _mockAutoBackupState(extra) {
        var st = Object.assign({}, _mockAutoBackup, { files: _mockAutoBackup.files.map(function (f) { return Object.assign({}, f); }) });
        return _json(Object.assign(st, extra || {}));
    }
    API_MAP['/api/backup/auto'] = function (opts) {
        var b = {};
        try { b = JSON.parse((opts && opts.body) || '{}'); } catch (e) { }
        if (String((opts && opts.method) || 'GET').toUpperCase() === 'POST') {
            if ('enabled' in b) _mockAutoBackup.enabled = !!b.enabled;
            if ('interval_hours' in b) _mockAutoBackup.interval_hours = parseInt(b.interval_hours, 10) || 24;
            if ('keep' in b) _mockAutoBackup.keep = parseInt(b.keep, 10) || 7;
            return _mockAutoBackupState({ success: true });
        }
        return _mockAutoBackupState();
    };
    API_MAP['/api/backup/auto/run'] = function () {
        var name = 'erispulse-backup-' + new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '').replace(/(\d{8})(\d{6})/, '$1-$2') + '.json';
        _mockAutoBackup.last_backup = Date.now() / 1000;
        _mockAutoBackup.files.unshift({ name: name, size: 48300, mtime: Date.now() / 1000 });
        _mockAutoBackup.files = _mockAutoBackup.files.slice(0, _mockAutoBackup.keep);
        return _mockAutoBackupState({ success: true, name: name });
    };
    API_MAP['/api/backup/auto/file'] = function (opts, url) {
        var name = decodeURIComponent((String(url).split('name=')[1] || '').split('&')[0]);
        var hit = _mockAutoBackup.files.filter(function (f) { return f.name === name; })[0];
        if (!hit) return _json({ error: 'backup not found' }, 404);
        return _json({ version: '2.0', timestamp: hit.mtime, backend: 'sqlite', config: {}, storage: {}, tables: [], audit_log: [] });
    };
    API_MAP['/api/backup/auto/delete'] = function (opts) {
        var name = '';
        try { name = JSON.parse(opts.body || '{}').name || ''; } catch (e) { }
        _mockAutoBackup.files = _mockAutoBackup.files.filter(function (f) { return f.name !== name; });
        return _mockAutoBackupState({ success: true });
    };
    API_MAP['/api/packages/git-upgrade'] = function (opts) {
        var url = '';
        try { url = JSON.parse(opts.body || '{}').git_url || ''; } catch (e) { }
        var taskId = 'mock_git_upgrade_' + _r(1000, 9999);
        setTimeout(function () {
            window._mockEmitInstall(taskId, [url]);
            // 升级完成后刷新记录的 installed_version（模拟后端行为）
            for (var i = 0; i < _mockGitPkgs.length; i++) {
                if (_mockGitPkgs[i].git_url === url) {
                    _mockGitPkgs[i].installed_version = '9f81c02fedba';
                    _mockGitPkgs[i].updated_at = Date.now() / 1000;
                }
            }
        }, 400);
        return _json({ success: true, task_id: taskId });
    };

    // 模拟安装任务：向当前 WS 推送 install_progress running → success
    window._mockEmitInstall = function (taskId, packages) {
        var emit = function (status, extra) {
            var ws = window._mockWsLast;
            if (!ws || ws.readyState !== 1 || !ws.onmessage) return;
            var msg = Object.assign({ type: 'install_progress', task_id: taskId, status: status, packages: packages, output: [status + ': ' + packages.join(', ')] }, extra || {});
            ws.onmessage({ data: JSON.stringify(msg) });
        };
        setTimeout(function () { emit('running'); }, 600);
        setTimeout(function () { emit('success'); }, 2200);
    };

    API_MAP['/api/framework/versions'] = function () {
        return _json({ current: '2.12.2', latest: '2.8.3', versions: _FRAMEWORK_VERSIONS });
    };

    API_MAP['/api/framework/update'] = function (opts) {
        var version = '2.8.4';
        try { version = JSON.parse(opts.body).version || version; } catch (e) { }
        setTimeout(function () { window._mockEmitInstall('mock_fw_update', ['ErisPulse==' + version]); }, 200);
        return _json({ success: true, task_id: 'mock_fw_update' });
    };
    var _mockAppearance = { _global_enabled: false, dash_title: 'ErisPulse Dashboard', theme: 'dark', font: 'sora', oled: false, bg_color: '', accent_color: '', bg_auto_theme: false };
    API_MAP['/api/appearance'] = function (opts) {
        if (opts && opts.method === 'PUT') {
            try {
                var body = JSON.parse(opts.body || '{}');
                if (body._global_enabled !== undefined) _mockAppearance._global_enabled = body._global_enabled;
                for (var k in body) { if (k !== '_global_enabled') _mockAppearance[k] = body[k]; }
            } catch (e) { }
            return _json({ success: true });
        }
        return _json({ appearance: Object.assign({}, _mockAppearance, { custom_fonts: _mockFonts }) });
    };
    var _mockFonts = [];
    API_MAP['/api/fonts/upload'] = function (opts) {
        var name = 'custom-' + Math.random().toString(36).slice(2, 8) + '.ttf';
        var url = '/Dashboard/static/res/fonts_upload/font_' + Math.random().toString(36).slice(2, 10);
        _mockFonts.push({ name: name.replace(/\.[^.]+$/, ''), url: url });
        return _json({ success: true, url: url, name: name });
    };
    API_MAP['/api/fonts/delete'] = function (opts) {
        try {
            var u = JSON.parse(opts.body || '{}').url;
            _mockFonts = _mockFonts.filter(function (f) { return f.url !== u; });
        } catch (e) { }
        return _json({ success: true });
    };
    // 框架语言：与界面语言同步（POST 写入）。缺省按框架习惯给 zh-CN，
    // 早先这里写死 'zh'，与界面侧的 zh-CN 永远不等，每次进 demo 都弹语言不一致提示
    var _mockFwLang = 'zh-CN';
    API_MAP['/api/i18n/language'] = function (opts) {
        if (opts && opts.method === 'POST') {
            try {
                var body = JSON.parse(opts.body || '{}');
                var m = { zh: 'zh-CN', 'zh-TW': 'zh-TW', en: 'en', ja: 'ja', ru: 'ru' };
                if (body.lang) _mockFwLang = m[body.lang] || body.lang;
            } catch (e) { }
            return _json({ success: true });
        }
        return _json({ language: _mockFwLang, supported: ['zh-CN', 'zh-TW', 'en', 'ja', 'ru'] });
    };
    API_MAP['/api/restart'] = function () { return _json({ success: true }); };
    API_MAP['/api/modules/action'] = function () { return _json({ success: true }); };

    // ── 令牌与登录保护 ──
    API_MAP['/api/security/token/regenerate'] = function (init) {
        // 预览-确认流：回显客户端提交的令牌
        var tk = 'demo';
        try {
            var b = JSON.parse((init && init.body) || '{}');
            if (b.token) tk = String(b.token);
        } catch (e) {}
        return _json({ success: true, token: tk });
    };

    // 事件构建器：校验口径同后端 _api_builder_validate
    API_MAP['/api/builder/validate'] = function (opts) {
        var b = {}; try { b = JSON.parse((opts && opts.body) || '{}'); } catch (e) {}
        var required = { message: ['message', 'alt_message', 'user_id'], notice: ['user_id'], request: ['user_id', 'comment'], meta: [] }[b.type];
        if (!required) return _json({ valid: false, errors: ['未知的事件类型: ' + b.type] });
        var errors = required.filter(function (f) { return b[f] == null || b[f] === ''; }).map(function (f) { return '缺少必填字段: ' + f; });
        if (b.time != null && !/^\d{10}$/.test(String(b.time))) errors.push('时间戳格式不正确（应为 10 位 Unix 时间戳）');
        return _json({ valid: errors.length === 0, errors: errors, warnings: [] });
    };
    API_MAP['/api/builder/submit'] = function (opts) {
        var b = {}; try { b = JSON.parse((opts && opts.body) || '{}'); } catch (e) {}
        var required = { message: ['message', 'alt_message', 'user_id'], notice: ['user_id'], request: ['user_id', 'comment'], meta: [] }[b.type] || null;
        if (!required) return _dslErr(400, { success: false, errors: ['未知的事件类型: ' + b.type] });
        var errors = required.filter(function (f) { return b[f] == null || b[f] === ''; }).map(function (f) { return '缺少必填字段: ' + f; });
        if (errors.length) return _dslErr(400, { success: false, errors: errors });
        _mockEvents.push(Object.assign({ id: 'evt_' + _r(10000, 99999), time: Math.floor(Date.now() / 1000) }, b));
        return _json({ success: true, message: '事件已提交' });
    };
    API_MAP['/api/builder/segments'] = function () {
        return _json({
            standard_segments: [
                { type: 'text', name: '文本', fields: [{ name: 'text', type: 'string', required: true }] },
                { type: 'mention', name: '@用户', fields: [{ name: 'user_id', type: 'string', required: true }, { name: 'user_name', type: 'string', required: false }] },
                { type: 'mention_all', name: '@全体', fields: [] },
                { type: 'image', name: '图片', fields: [{ name: 'file', type: 'string', required: true }] },
                { type: 'reply', name: '回复', fields: [{ name: 'message_id', type: 'string', required: true }] }
            ],
            platform_segments: {
                yunhu: [{ type: 'yunhu_form', name: '表单', fields: [{ name: 'form_id', type: 'string' }] }],
                telegram: [{ type: 'telegram_sticker', name: '贴纸', fields: [{ name: 'file_id', type: 'string' }] }]
            }
        });
    };

    API_MAP['/api/routes'] = function () {
        return _json({
            http_routes: [
                { path: '/', full_path: '/Dashboard/', method: 'GET', module: 'Dashboard', handler: { name: '_serve_index', file: 'Core.py', line: 1 } },
                { path: '/api/status', full_path: '/Dashboard/api/status', method: 'GET', module: 'Dashboard', handler: { name: '_api_status', file: 'Core.py', line: 800 } },
                { path: '/api/system', full_path: '/Dashboard/api/system', method: 'GET', module: 'Dashboard', handler: { name: '_api_system', file: 'Core.py', line: 850 } },
                { path: '/api/adapters', full_path: '/Dashboard/api/adapters', method: 'GET', module: 'Dashboard', handler: { name: '_api_adapters', file: 'Core.py', line: 870 } },
                { path: '/api/modules', full_path: '/Dashboard/api/modules', method: 'GET', module: 'Dashboard', handler: { name: '_api_modules', file: 'Core.py', line: 900 } },
                { path: '/api/events', full_path: '/Dashboard/api/events', method: 'GET', module: 'Dashboard', handler: { name: '_api_events', file: 'Core.py', line: 920 } },
                { path: '/api/config', full_path: '/Dashboard/api/config', method: 'GET', module: 'Dashboard', handler: { name: '_api_config_get', file: 'Core.py', line: 940 } },
                { path: '/api/config', full_path: '/Dashboard/api/config', method: 'PUT', module: 'Dashboard', handler: { name: '_api_config_set', file: 'Core.py', line: 960 } },
                { path: '/api/routes', full_path: '/Dashboard/api/routes', method: 'GET', module: 'Dashboard', handler: { name: '_api_routes', file: 'Core.py', line: 980 } },
                { path: '/api/cluster/nodes', full_path: '/Dashboard/api/cluster/nodes', method: 'GET', module: 'Dashboard', handler: { name: '_api_cluster_nodes_list', file: 'Core.py', line: 1011 } },
                { path: '/api/cluster/nodes', full_path: '/Dashboard/api/cluster/nodes', method: 'POST', module: 'Dashboard', handler: { name: '_api_cluster_nodes_add', file: 'Core.py', line: 1012 } },
                { path: '/api/cluster/overview', full_path: '/Dashboard/api/cluster/overview', method: 'GET', module: 'Dashboard', handler: { name: '_api_cluster_overview', file: 'Core.py', line: 1019 } },
                { path: '/api/store/remote', full_path: '/Dashboard/api/store/remote', method: 'GET', module: 'Dashboard', handler: { name: '_api_store_remote', file: 'Core.py', line: 1035 } },
                { path: '/api/restart', full_path: '/Dashboard/api/restart', method: 'POST', module: 'Dashboard', handler: { name: '_api_restart', file: 'Core.py', line: 1050 } },
                { path: '/api/health', full_path: '/api/health', method: 'GET', module: 'Core', handler: { name: '_health_check', file: 'server.py', line: 100 } }
            ],
            ws_routes: [
                { path: '/ws', full_path: '/Dashboard/ws', module: 'Dashboard', has_auth: true, handler: { name: '_ws_handler', file: 'Core.py', line: 780 } }
            ]
        });
    };

    API_MAP['/api/message-stats'] = function () {
        var hourly = {};
        var now = Date.now() / 1000;
        for (var i = 0; i < 24; i++) {
            var key = Math.floor((now - i * 3600) / 3600) * 3600;
            hourly[String(key)] = _r(5, 80);
        }
        return _json({
            total_events: 367,
            by_type: { Text: 287, Image: 42, At: 18, Reply: 12, Face: 8 },
            by_platform: { Yunhu: 156, OneBot11: 120, Telegram: 89, Discord: 67, Kook: 55 },
            hourly: hourly
        });
    };

    API_MAP['/api/commands'] = function () {
        return _json({
            acl_default_allow: true,
            platforms: ['Yunhu', 'OneBot11', 'Telegram', 'Discord', 'Kook'],
            global_settings: { prefix: '/', prefixes: ['/'], case_sensitive: true, allow_space_prefix: false, must_at_bot: false },
            commands: [
                { name: 'help', help: '显示帮助信息', usage: '/help [命令名]', group: '通用', hidden: false, owner: 'Dashboard', original_aliases: ['帮助'], custom_aliases: [], enabled: true, allowed_platforms: [], blocked_platforms: [], transform_to: null, acl: { allow: [], deny: [] }, params: {} },
                { name: 'echo', help: '回显消息', usage: '/echo <内容>', group: '测试', hidden: false, owner: 'DemoTools', original_aliases: [], custom_aliases: ['say'], enabled: true, allowed_platforms: [], blocked_platforms: [], transform_to: null, acl: { allow: ['onebot11:10001'], deny: [] }, params: { hidden: false } },
                { name: 'weather', help: '查询天气', usage: '/weather <城市>', group: '工具', hidden: false, owner: 'Weather', original_aliases: ['天气'], custom_aliases: [], enabled: true, allowed_platforms: [], blocked_platforms: [], transform_to: null, acl: { allow: [], deny: ['telegram:u_spam'] }, params: {} },
                { name: 'status', help: '查看系统状态', usage: '/status', group: '管理', hidden: false, owner: 'Dashboard', original_aliases: ['状态'], custom_aliases: [], enabled: true, allowed_platforms: [], blocked_platforms: [], transform_to: null, acl: { allow: [], deny: [] }, params: {} },
                { name: 'admin', help: '管理命令', usage: '/admin <操作>', group: '管理', hidden: true, owner: 'DemoAdmin', original_aliases: [], custom_aliases: [], enabled: false, allowed_platforms: ['qq', 'telegram'], blocked_platforms: [], transform_to: 'status', acl: { allow: [], deny: [] }, params: { master: true, hidden: true } }
            ]
        });
    };

    API_MAP['/api/commands/settings'] = function () { return _json({ success: true, command: { prefix: '/', case_sensitive: true, allow_space_prefix: false, must_at_bot: false } }); };

    // 须排在 /api/master 之前：mock 路由按前缀匹配，否则会被 /api/master 吞掉
    API_MAP['/api/master/candidates'] = function () {
        var now = NOW;
        return _json({
            candidates: [
                { platform: 'OneBot11', user_id: '10001', nickname: 'Airi', ts: now - 120 },
                { platform: 'OneBot11', user_id: '23333', nickname: '雪风', ts: now - 600 },
                { platform: 'Telegram', user_id: 'u_spam', nickname: '', ts: now - 1800 },
                { platform: 'Yunhu', user_id: 'user_001', nickname: '管理员', ts: now - 3600 },
                { platform: 'Kook', user_id: 'kx_8899', nickname: 'KxTalker', ts: now - 7200 }
            ]
        });
    };

    API_MAP['/api/master'] = function (opts) {
        if (opts && opts.method === 'PUT') return _json({ success: true, master: { users: { Yunhu: ['user_001'], Telegram: ['user_002'] } } });
        return _json({
            master: { users: { Yunhu: ['user_001'], Telegram: ['user_002'], Discord: ['user_555'] } },
            platforms: ['Yunhu', 'OneBot11', 'Telegram', 'Discord', 'Kook'],
            providers: [
                { name: 'vip_provider', owner: 'DemoVIP' },
                { name: 'builtin_admins', owner: '' }
            ]
        });
    };

    API_MAP['/api/scope'] = function (opts) {
        if (opts && opts.method === 'PUT') return _json({ success: true });
        return _json({
            supported: true,
            default_allow: true,
            topology: {
                platforms: {
                    OneBot11: { modules: ['Chat', 'Tool*'], blocked: ['re:^Danger'] }
                },
                bots: {
                    OneBot11: { '10001': { modules: ['Chat'], blocked: [], merge: true } }
                },
                sessions: {
                    Telegram: { 'g_blocked': { modules: [], blocked: ['Music'] } }
                },
                identity: {
                    adapters: { Kook: { deny: true } },
                    bots: { OneBot11: { '10002': { deny: true } } },
                    sessions: { OneBot11: { 'g_spam': { deny: true } } },
                    users: { OneBot11: { 'u_bad': { deny: true }, 'spam_*': { deny: true }, 'u_admin': { allow: true } } }
                },
                actions: {
                    Weather: { send: { deny: true }, api: { allow: ['get_*'] } },
                    Chat: { call: { deny: ['re:^internal_'] } }
                }
            },
            stats: { module_calls: 1258, module_filtered: 23, identity_checks: 1180, identity_denied: 7, action_checks: 640, action_denied: 4, cache_hits: 2861, cache_misses: 217 },
            runtime_bindings: [
                { path: 'bots.OneBot11.10001.modules', owner: 'DemoScheduler', value: { modules: ['Cron'], blocked: [] } }
            ]
        });
    };
    API_MAP['/api/scope/module'] = function (opts) { return _json({ success: true, removed: opts && opts.method === 'DELETE' }); };
    API_MAP['/api/scope/identity'] = function (opts) { return _json({ success: true, removed: opts && opts.method === 'DELETE' }); };
    API_MAP['/api/scope/action'] = function (opts) { return _json({ success: true, removed: opts && opts.method === 'DELETE' }); };
    API_MAP['/api/scope/test'] = function (opts) {
        var body = {};
        try { body = JSON.parse((opts && opts.body) || '{}'); } catch (e) {}
        var allowed = body.kind !== 'identity' || (body.user_id || '').indexOf('bad') === -1;
        return _json({ kind: body.kind || 'module', allowed: allowed });
    };
    API_MAP['/api/scope/stats/reset'] = function () { return _json({ success: true }); };
    API_MAP['/api/scope/runtime/cleanup'] = function () { return _json({ success: true, removed: 1 }); };
    API_MAP['/api/scope/export'] = function () {
        return _json({
            type: 'erispulse_scope_config',
            version: 1,
            exported_at: new Date().toISOString().slice(0, 19),
            default_allow: true,
            config: {
                platforms: { OneBot11: { modules: ['Chat', 'Tool*'], blocked: ['re:^Danger'] } },
                bots: { OneBot11: { '10001': { modules: ['Chat'], blocked: [], merge: true } } },
                sessions: { Telegram: { 'g_blocked': { modules: [], blocked: ['Music'] } } },
                identity: {
                    adapters: { Kook: { deny: true } },
                    bots: {},
                    sessions: {},
                    users: { OneBot11: { 'u_bad': { deny: true }, 'u_admin': { allow: true } } }
                },
                actions: { Weather: { send: { deny: true }, api: { allow: ['get_*'] } } }
            }
        });
    };
    API_MAP['/api/scope/import'] = function (opts) {
        var counts = { platforms: 1, bots: 1, sessions: 0, identity: 2, actions: 2 };
        return _json({ success: true, mode: 'merge', imported: counts });
    };

    API_MAP['/api/topology'] = function () {
        return _json({
            supported: true,
            topology: {
                modules: {
                    Dashboard: { loaded: true, enabled: true, depends: [], info: { version: '1.11.0', description: 'Web 管理面板' }, commands: ['help', 'status'], handlers: { message: 2 }, routes: { http: ['/Dashboard/'], ws: ['/Dashboard/ws'], sse: [] }, lifecycle_hooks: 3 },
                    Chat: { loaded: true, enabled: true, depends: ['Weather'], info: { version: '2.0.1', description: '聊天模块' }, commands: ['chat'], handlers: { message: 4 }, routes: { http: [], ws: [], sse: [] }, lifecycle_hooks: 1 },
                    Weather: { loaded: true, enabled: true, depends: [], info: { version: '1.2.0', description: '天气查询' }, commands: ['weather'], handlers: {}, routes: { http: ['/Weather/api/current'], ws: [], sse: [] }, lifecycle_hooks: 0 },
                    DemoScheduler: { loaded: false, enabled: true, depends: ['Chat'], info: { version: '0.9.0', description: '定时任务' }, commands: [], handlers: {}, routes: { http: [], ws: [], sse: [] }, lifecycle_hooks: 2 }
                },
                adapters: {
                    OneBot11: { status: 'started', enabled: true, bots: { '10001': { status: 'online', last_active: NOW - 60, info: { nickname: '主号' } }, '10002': { status: 'offline', last_active: NOW - 86400, info: {} } } },
                    Telegram: { status: 'started', enabled: true, bots: { 'tg_bot': { status: 'online', last_active: NOW - 30, info: { username: 'demo_bot' } } } },
                    Kook: { status: 'stopped', enabled: false, bots: {} }
                },
                scope: {
                    platforms: { OneBot11: { modules: ['Chat', 'Tool*'], blocked: ['re:^Danger'] } },
                    bots: { OneBot11: { '10001': { modules: ['Chat'], blocked: [] } } },
                    sessions: {},
                    identity: { adapters: { Kook: { deny: true } }, bots: {}, sessions: {}, users: {} },
                    actions: { Weather: { send: { deny: true } } }
                }
            }
        });
    };

    API_MAP['/api/views'] = function () { return _json({ views: [] }); };

    var _mockClusterNodes = [
        {
            id: 'node_a',
            name: '生产节点 A',
            url: 'http://192.168.1.100:8000/Dashboard',
            enabled: true,
            online: true,
            latency_ms: 12,
            dashboard_version: '1.5.8',
            capabilities: { status: { supported: true }, system: { supported: true }, adapters: { supported: true }, modules: { supported: true }, bots: { supported: true }, events: { supported: true }, config: { supported: true }, storage: { supported: true }, store: { supported: true }, packages: { supported: true }, logs: { supported: true }, lifecycle: { supported: true }, audit: { supported: true }, files: { supported: true }, commands: { supported: true }, event_builder: { supported: false }, config_source: { supported: true }, module_views: { supported: false }, performance: { supported: true }, routes: { supported: true }, message_stats: { supported: true }, framework_update: { supported: true } }
        },
        {
            id: 'node_b',
            name: '测试节点 B',
            url: 'http://10.0.0.50:8000/Dashboard',
            enabled: true,
            online: false,
            latency_ms: -1,
            dashboard_version: '1.5.6',
            capabilities: { status: { supported: true }, system: { supported: true }, adapters: { supported: true }, modules: { supported: true } }
        }
    ];

    API_MAP['/api/cluster/nodes'] = function (opts) {
        if (opts && opts.method === 'POST') {
            return _json({ success: true, node: { id: 'new_node', name: 'New Node', url: 'http://example.com:8000/Dashboard', enabled: true, online: false, latency_ms: -1 } });
        }
        return _json({
            nodes: _mockClusterNodes,
            local: { id: 'local', name: '本地实例' }
        });
    };

    API_MAP['/api/cluster/overview'] = function () {
        var fw = { version: '2.12.2', python_version: '3.13.0' };
        var adaptersSummary = {
            Yunhu: { running: true, bot_count: 1 },
            OneBot11: { running: true, bot_count: 1 },
            Telegram: { running: true, bot_count: 1 },
            Discord: { running: true, bot_count: 1 },
            Kook: { running: false, bot_count: 0 }
        };
        var modules = { Dashboard: true, HelpModule: true, Cron: true, Weather: false, Takumi: true, OpenAI: false };
        return _json({
            nodes: {
                local: {
                    online: true,
                    name: '本地实例',
                    latency_ms: 0,
                    dashboard_version: '1.5.8',
                    status: {
                        framework: fw,
                        adapters: adaptersSummary,
                        modules: modules,
                        adapters_count: 4,
                        modules_count: 4,
                        events_count: 615
                    },
                    system: {
                        uptime_seconds: Math.floor(NOW - START_TIME),
                        uptime_human: '3d 7h 42m',
                        memory: _mockMem(),
                        process: { threads: 12, connections: 8 },
                        total_events: 615
                    }
                },
                node_a: {
                    online: true,
                    name: '生产节点 A',
                    latency_ms: 12,
                    dashboard_version: '1.5.8',
                    status: {
                        framework: { version: '2.4.2', python_version: '3.12.0' },
                        adapters: { Yunhu: { running: true, bot_count: 1 }, Telegram: { running: true, bot_count: 1 } },
                        modules: { Dashboard: true, HelpModule: true },
                        adapters_count: 2,
                        modules_count: 2,
                        events_count: 340
                    },
                    system: {
                        uptime_seconds: 180000,
                        uptime_human: '2d 2h 0m',
                        memory: _mockMem(),
                        process: { threads: 8, connections: 5 },
                        total_events: 340
                    }
                },
                node_b: {
                    online: false,
                    name: '测试节点 B',
                    _error: true
                }
            }
        });
    };

    API_MAP['/api/cluster/sync/events'] = function (opts) {
        var body = {};
        try { body = JSON.parse((opts && opts.body) || '{}'); } catch (e) {}
        var targets = body.target_nodes || [];
        var total = Math.min(Number(body.limit) || 100, 42);
        var results = {};
        targets.forEach(function (id, i) {
            results[id] = i === 0
                ? { success: true, sent: total, failed: 0 }
                : { success: true, sent: Math.max(0, total - 5), failed: 5, error: 'inject_failed' };
        });
        return _json({
            ok: true,
            dry_run: !!body.dry_run,
            source: body.source_node || 'local',
            total: total,
            events: [],
            results: results
        });
    };

    API_MAP['/api/backup/export'] = function () {
        return _json({
            version: '2.0',
            config: { Dashboard: { title: 'ErisPulse Dashboard' } },
            storage: {},
            tables: [],
            audit_log: []
        });
    };
    API_MAP['/api/backup/import'] = function () { return _json({ success: true, config_restored: 0, storage_restored: 0, tables: [] }); };

    API_MAP['/api/files/browse'] = function (opts, url) {
        var params = new URLSearchParams(url.split('?')[1] || '');
        var path = params.get('path') || '.';
        var base = path === '.' ? '' : path.replace(/\/+$/, '') + '/';
        var entries = [
            { name: '..', path: path === '.' ? '..' : base + '..', type: 'directory', size: 0, modified: NOW - 86400, permissions: 'drwxr-xr-x' },
            { name: 'config', path: base + 'config', type: 'directory', size: 0, modified: NOW - 3600, permissions: 'drwxr-xr-x' },
            { name: 'data', path: base + 'data', type: 'directory', size: 0, modified: NOW - 7200, permissions: 'drwxr-xr-x' },
            { name: 'logs', path: base + 'logs', type: 'directory', size: 0, modified: NOW - 1800, permissions: 'drwxr-xr-x' },
            { name: 'modules', path: base + 'modules', type: 'directory', size: 0, modified: NOW - 600, permissions: 'drwxr-xr-x' },
            { name: 'pyproject.toml', path: base + 'pyproject.toml', type: 'file', size: 1024, modified: NOW - 86400, permissions: '-rw-r--r--' },
            { name: 'main.py', path: base + 'main.py', type: 'file', size: 512, modified: NOW - 43200, permissions: '-rw-r--r--' },
            { name: 'README.md', path: base + 'README.md', type: 'file', size: 2048, modified: NOW - 172800, permissions: '-rw-r--r--' },
            { name: '.env', path: base + '.env', type: 'file', size: 128, modified: NOW - 259200, permissions: '-rw-------' }
        ];
        return _json({ path: path, entries: entries });
    };

    API_MAP['/api/files/read'] = function () {
        return _json({ content: '# ErisPulse Project\nimport ErisPulse\n\nprint("Hello from ErisPulse!")\n', path: 'main.py', language: 'python' });
    };
    API_MAP['/api/files/write'] = function () { return _json({ success: true }); };
    API_MAP['/api/files/upload'] = function () { return _json({ success: true }); };
    API_MAP['/api/files/download'] = function () { return _json({ content: 'demo file content' }); };
    API_MAP['/api/files/mkdir'] = function () { return _json({ success: true }); };
    API_MAP['/api/files/delete'] = function () { return _json({ success: true }); };
    API_MAP['/api/files/rename'] = function () { return _json({ success: true }); };
    API_MAP['/api/files/copy'] = function () { return _json({ success: true }); };
    API_MAP['/api/files/chmod'] = function () { return _json({ success: true }); };
    API_MAP['/api/files/stat'] = function () { return _json({ size: 1024, modified: NOW - 3600, permissions: '-rw-r--r--' }); };
    API_MAP['/api/files/search'] = function () { return _json({ results: [] }); };
    API_MAP['/api/files/compress'] = function () { return _json({ success: true }); };
    API_MAP['/api/files/decompress'] = function () { return _json({ success: true }); };

    var _mockAdapterConfigs = {
        // 真实适配器声明（源自 SDK/Adapter 各适配器 ConfigClass / AccountConfigClass）
        Yunhu: {
            config_key: 'Yunhu', has_config: true, has_accounts: true,
            schema: { fields: {
                base_url: { type: 'string', description: 'Bot 开放 API 地址', group: 'connection', order: 1 },
                web_api_base_url: { type: 'string', description: '公开 Web API 地址（非官方，用于信息查询）', group: 'connection', order: 2 },
                ws_base_url: { type: 'string', description: 'WebSocket 订阅地址', group: 'connection', order: 3 },
            }},
            values: { base_url: 'https://chat-go.jwzhd.com/open-apis/v1', web_api_base_url: 'https://chat-web-go.jwzhd.com', ws_base_url: 'wss://ws.jwzhd.com/subscribe' },
            account_schema: { fields: {
                token: { type: 'string', secret: true, description: '机器人 Token', required: true, group: 'basic', order: 2 },
                mode: { type: 'string', widget: 'select', description: '事件接收模式', group: 'connection', order: 3, options: [ { label: 'WebSocket', value: 'ws' }, { label: 'Webhook', value: 'webhook' } ] },
                webhook_path: { type: 'string', description: 'Webhook 路径（仅 webhook 模式）', group: 'connection', order: 4 },
            }},
            accounts: { default: { enabled: true, token: 'yunhu_demo_token_AbCdEf123', mode: 'ws', webhook_path: '/webhook' } }
        },
        QQBot: {
            config_key: 'QQBot', has_config: true, has_accounts: true,
            schema: { fields: {
                intents: { type: 'string', description: '订阅的 intents（JSON数组）：支持事件位序号（如 25）或事件名（如 GROUP_AND_C2C_EVENT）。常用位：0=GUILDS 9=GUILD_MESSAGES 12=DIRECT_MESSAGE 24=GROUP_MEMBER 25=群/私聊 26=INTERACTION 27=MESSAGE_AUDIT', group: 'connection', order: 1 },
            }},
            values: { intents: '[0, 9, 12, 25, 26, 27]' },
            account_schema: { fields: {
                appid: { type: 'string', description: 'QQ机器人应用ID（QQ开放平台获取）', required: true, group: 'basic', order: 1 },
                secret: { type: 'string', secret: true, description: 'QQ机器人客户端密钥（QQ开放平台获取）', required: true, group: 'basic', order: 2 },
                mode: { type: 'string', widget: 'select', description: '事件接收方式：websocket=长连接，webhook=HTTP回调', group: 'connection', order: 3, options: [ { label: 'WebSocket 长连接', value: 'websocket' }, { label: 'Webhook 回调', value: 'webhook' } ] },
                api_base_url: { type: 'string', description: 'OpenAPI 根地址（默认官方地址，可自定义用于代理）', group: 'advanced', order: 4 },
                access_token_url: { type: 'string', description: '自定义 access_token 接口地址（留空使用官方接口）', group: 'advanced', order: 5 },
                gateway_url: { type: 'string', description: 'WebSocket 网关地址（留空时通过 /gateway/bot 动态获取）', group: 'connection', order: 6 },
                webhook_path: { type: 'string', description: 'Webhook 模式的回调路径（mode=webhook 时生效）', group: 'connection', order: 7 },
                bot_id: { type: 'string', description: '机器人ID（留空时连接后自动获取，也可手动填写用于 Using() 定位账户）', group: 'basic', order: 8 },
                sandbox: { type: 'boolean', widget: 'switch', description: '[已废弃] 官方已统一使用 api.bot.qq.com，此字段仅用于兼容旧配置', group: 'advanced', order: 99 },
            }},
            values: {},
            accounts: { default: { enabled: true, mode: 'websocket', api_base_url: 'https://api.bot.qq.com', webhook_path: '/webhook', appid: '', secret: '' } }
        },
        OneBot11: {
            config_key: 'OneBot', has_config: true, has_accounts: true,
            schema: { fields: {} },
            values: {},
            account_schema: { fields: {
                mode: { type: 'string', widget: 'select', description: '连接模式: server(被动) 或 client(主动)', group: 'connection', order: 2, options: [ { label: 'Server', value: 'server' }, { label: 'Client', value: 'client' } ] },
                url: { type: 'string', description: 'Client模式 WebSocket 地址', group: 'client', order: 3 },
                token: { type: 'string', secret: true, description: '认证Token（Client模式连接Token / Server模式验证Token）', group: 'connection', order: 4 },
                server_path: { type: 'string', description: 'Server模式 WebSocket 路径', group: 'server', order: 5 },
            }},
            accounts: { default: { enabled: true, mode: 'server', url: 'ws://127.0.0.1:3001', token: '', server_path: '/' } }
        },
        SnowLuma: {
                "config_key": "SnowLuma_Adapter",
                "has_config": true,
                "has_accounts": true,
                "schema": {
                        "fields": {}
                },
                "values": {},
                "account_schema": {
                        "fields": {
                                "mode": {
                                        "type": "string",
                                        "widget": "select",
                                        "description": "连接模式: client(主动连WS) / server(反向WS) / http(HTTP API+轮询) / webhook(HTTP API+上报)",
                                        "group": "connection",
                                        "order": 1,
                                        "options": [
                                                {
                                                        "label": "Client",
                                                        "value": "client"
                                                },
                                                {
                                                        "label": "Server",
                                                        "value": "server"
                                                },
                                                {
                                                        "label": "HTTP",
                                                        "value": "http"
                                                },
                                                {
                                                        "label": "Webhook",
                                                        "value": "webhook"
                                                }
                                        ]
                                },
                                "url": {
                                        "type": "string",
                                        "description": "Client 模式的 WebSocket 地址（SnowLuma 默认 ws://127.0.0.1:3001）",
                                        "group": "connection",
                                        "order": 2,
                                        "show_if": {
                                                "field": "mode",
                                                "op": "eq",
                                                "value": "client"
                                        }
                                },
                                "server_path": {
                                        "type": "string",
                                        "description": "Server 模式的 WebSocket 路径",
                                        "group": "connection",
                                        "order": 3,
                                        "show_if": {
                                                "field": "mode",
                                                "op": "eq",
                                                "value": "server"
                                        }
                                },
                                "http_url": {
                                        "type": "string",
                                        "description": "http/webhook 模式的 API 地址",
                                        "group": "connection",
                                        "order": 4,
                                        "show_if": {
                                                "field": "mode",
                                                "op": "in",
                                                "value": [
                                                        "http",
                                                        "webhook"
                                                ]
                                        }
                                },
                                "poll_interval": {
                                        "type": "integer",
                                        "description": "http 模式事件轮询间隔（秒）",
                                        "group": "connection",
                                        "order": 5,
                                        "show_if": {
                                                "field": "mode",
                                                "op": "eq",
                                                "value": "http"
                                        }
                                },
                                "webhook_path": {
                                        "type": "string",
                                        "description": "webhook 模式上报路由前缀",
                                        "group": "connection",
                                        "order": 6,
                                        "show_if": {
                                                "field": "mode",
                                                "op": "eq",
                                                "value": "webhook"
                                        }
                                },
                                "token": {
                                        "type": "string",
                                        "secret": true,
                                        "description": "访问令牌（Bearer 认证）",
                                        "group": "auth",
                                        "order": 7
                                }
                        }
                },
                "accounts": {
                        "小eris": {
                                "enabled": true,
                                "mode": "client",
                                "url": "ws://127.0.0.1:3001",
                                "token": "",
                                "server_path": "/",
                                "http_url": "http://127.0.0.1:3000",
                                "poll_interval": 1.0,
                                "webhook_path": "/snowluma_{account}"
                        },
                        "Amer": {
                                "enabled": true,
                                "mode": "client",
                                "url": "ws://192.168.1.100:3001",
                                "token": "",
                                "server_path": "/",
                                "http_url": "http://127.0.0.1:3000",
                                "poll_interval": 1.0,
                                "webhook_path": "/snowluma_{account}"
                        }
                }
        },
        Discord: {
            config_key: 'Discord', has_config: false, has_accounts: true,
            schema: { fields: {} },
            values: {},
            account_schema: { fields: {
                token: { type: 'string', secret: true, description: 'Discord Bot Token', required: true, order: 1 },
                intents: { type: 'integer', description: 'Gateway Intents 位掩码（默认 GUILDS|GUILD_MESSAGES|MESSAGE_CONTENT = 33281）', order: 2 },
            }},
            accounts: { default: { enabled: true, token: '', intents: 33281 } }
        },
        Kook: {
            config_key: 'Kook', has_config: false, has_accounts: true,
            schema: { fields: {} },
            values: {},
            account_schema: { fields: {
                token: { type: 'string', secret: true, description: 'Kook Bot Token', required: true, order: 1 },
                bot_id: { type: 'string', description: '机器器人ID（可选，不填则以token推断）', order: 2 },
                compress: { type: 'boolean', widget: 'switch', description: '是否启用WebSocket数据压缩', order: 3 },
            }},
            accounts: { default: { enabled: true, token: '', bot_id: '', compress: true } }
        },
        Telegram: {
            config_key: 'Telegram', has_config: false, has_accounts: true,
            schema: { fields: {} },
            values: {},
            account_schema: { fields: {
                token: { type: 'string', secret: true, description: 'Telegram Bot Token', required: true, order: 1 },
                proxy: { type: 'string', description: 'HTTP 代理地址（可选）', order: 2 },
            }},
            accounts: { default: { enabled: true, token: '7842139046:AAEhBO9xK_demo_token_FkMzqW', proxy: '' } }
        },
    };

    var _realFetch = window.fetch;
    window.fetch = function (input, init) {
        if (typeof input === 'string' && input.indexOf('/api/') !== -1) {
            var url = input.replace(/^.*\/Dashboard/, '');
            var matchPath = url.split('?')[0];
            if (url.indexOf('/api/cluster/proxy/') === 0) {
                return _json({ error: 'node_not_found' }, 50);
            }
            if (matchPath.match(/\/api\/cluster\/nodes\/[^/]+\/ping$/)) {
                return _json({ online: Math.random() > 0.3, latency_ms: _r(5, 120) });
            }
            if (matchPath.match(/\/api\/cluster\/nodes\/[^/]+\/probe$/)) {
                return _json({ online: true, latency_ms: _r(5, 50), dashboard_version: '1.5.8', capabilities: {} });
            }
            if (matchPath.match(/\/api\/cluster\/nodes\/[^/]+\/status$/)) {
                return _json({ online: true, latency_ms: 12, dashboard_version: '1.5.8', status: {}, system: {}, capabilities: {} });
            }
            if (init && init.method === 'PUT' && matchPath.match(/\/api\/cluster\/nodes\//)) {
                return _json({ success: true, node: { id: matchPath.split('/').pop(), name: 'Updated Node', url: 'http://updated:8000/Dashboard', enabled: true } });
            }
            if (init && init.method === 'DELETE' && matchPath.match(/\/api\/cluster\/nodes\//)) {
                return _json({ success: true });
            }
            if (matchPath.match(/^\/api\/adapter\/[^/]+\/connection$/)) {
        var connPlat = decodeURIComponent(matchPath.split('/')[3]);
        return _json({ supported: true, connection: { base_url: 'http://127.0.0.1:8000', http: ['http://127.0.0.1:8000/' + connPlat + '/webhook'], ws: ['ws://127.0.0.1:8000/' + connPlat + '/ws'] } });
    }
        var adapterMatch = matchPath.match(/^\/api\/adapter\/([^/]+)\/(config|accounts)(\/.*)?$/);
            if (adapterMatch) {
                var aPlatform = adapterMatch[1];
                var aAction = adapterMatch[2];
                var aSub = adapterMatch[3] || '';
                var aCfg = _mockAdapterConfigs[aPlatform];
                if (!aCfg) return _json({ error: 'Adapter not found' }, 50);
                if (aAction === 'config') {
                    if (init && init.method === 'PUT') return _json({ success: true });
                    return _json({
                        platform: aPlatform, config_key: aCfg.config_key,
                        has_config: aCfg.has_config, has_accounts: aCfg.has_accounts,
                        schema: aCfg.schema, values: aCfg.values,
                        account_schema: aCfg.account_schema, accounts: aCfg.accounts,
                        accounts_key: aCfg.config_key + '.accounts',
                    });
                }
                if (aAction === 'accounts') {
                    if (aSub === '/add') {
                        try {
                            var addBody = JSON.parse(init.body || '{}');
                            if (addBody.name) {
                                aCfg.accounts = aCfg.accounts || {};
                                aCfg.accounts[addBody.name] = { enabled: true, name: addBody.name };
                            }
                        } catch (e) { }
                        return _json({ success: true });
                    }
                    if (aSub && init && init.method === 'DELETE') {
                        // 删除账户：落盘（移除对应键），保持与真实后端一致
                        try {
                            var delName = decodeURIComponent(aSub.slice(1));
                            if (aCfg.accounts) delete aCfg.accounts[delName];
                        } catch (e) { }
                        return _json({ success: true });
                    }
                    if (init && init.method === 'PUT') {
                        // 保存账户（含重命名迁移 / .bots→.accounts 场景）：整体写回
                        try {
                            var putBody = JSON.parse(init.body || '{}');
                            if (putBody.accounts) aCfg.accounts = putBody.accounts;
                        } catch (e) { }
                        return _json({ success: true });
                    }
                    return _json({
                        schema: aCfg.account_schema,
                        accounts: aCfg.accounts || {},
                        accounts_key: aCfg.config_key + '.accounts',
                    });
                }
            }
            var shadowDiffMatch = matchPath.match(/^\/api\/modules\/([^/]+)\/shadow\/diff$/);
            if (shadowDiffMatch) {
                return _json({
                    supported: true, module: shadowDiffMatch[1],
                    shadow_owner: shadowDiffMatch[1] + '@shadow-1', active: true, count: 3,
                    aligned: [
                        { event: 'message/group', online: 'send:Text', shadow: 'send:Text', match: true },
                        { event: 'message/group', online: 'send:Image', shadow: 'send:Markdown', match: false },
                        { event: 'notice/group_increase', online: 'send:Text', shadow: 'silent', match: false }
                    ]
                });
            }
            var moduleMatch = matchPath.match(/^\/api\/module\/([^/]+)\/config$/);
            if (moduleMatch) {
                var mName = moduleMatch[1];
                var _mockModuleConfigs = {
                    'HelpModule': {
                        config_key: 'HelpModule', has_config: true,
                        schema: { fields: {
                            response_prefix: { type: 'string', description: '回显前缀', order: 1 },
                            max_length: { type: 'integer', description: '最大字符数', order: 2 },
                            random_reply: { type: 'boolean', widget: 'switch', description: '随机回复', order: 3 },
                        }},
                        values: { response_prefix: '你说：', max_length: 200, random_reply: false }
                    },
                    'Cron': {
                        config_key: 'Cron', has_config: true,
                        schema: { fields: {
                            rules_file: { type: 'string', description: '规则文件路径', order: 1 },
                            match_mode: { type: 'string', widget: 'select', options: ['exact', 'fuzzy', 'regex'], description: '匹配模式', order: 2 },
                            cooldown: { type: 'integer', description: '冷却时间（秒）', order: 3 },
                            ignore_case: { type: 'boolean', widget: 'switch', description: '忽略大小写', order: 4 },
                        }},
                        values: { rules_file: 'rules.yaml', match_mode: 'exact', cooldown: 5, ignore_case: true }
                    },
                    'Weather': {
                        config_key: 'Weather', has_config: true,
                        schema: { fields: {
                            max_tasks: { type: 'integer', description: '最大任务数', order: 1 },
                            default_interval: { type: 'integer', description: '默认执行间隔（秒）', order: 2 },
                            persist_tasks: { type: 'boolean', widget: 'switch', description: '持久化任务', order: 3 },
                        }},
                        values: { max_tasks: 50, default_interval: 3600, persist_tasks: true }
                    }
                };
                var mCfg = _mockModuleConfigs[mName];
                if (!mCfg) return _json({ error: 'Module config not found' }, 50);
                if (init && init.method === 'PUT') return _json({ success: true });
                return _json(mCfg);
            }
            // PUT /api/commands/{name}（保存命令编辑）：会落到前缀键 /api/commands（列表），先拦
            if (init && init.method === 'PUT' && matchPath.indexOf('/api/commands/') === 0) {
                return _json({ success: true });
            }
            // 精确匹配优先，其次最长前缀
            var handler = API_MAP[matchPath] || null;
            if (!handler) {
                var best = '';
                for (var key in API_MAP) {
                    if (matchPath.indexOf(key + '/') === 0 && key.length > best.length) best = key;
                }
                if (best) handler = API_MAP[best];
            }
            if (handler) {
                return handler(init || {}, input);
            }
            return _json({ error: 'not_found' }, 50);
        }
        return _realFetch.call(this, input, init);
    };

    window._mockWebSocket = function (url) {
        var self = this;
        this.url = url;
        this.readyState = 1;
        this.onopen = null;
        this.onclose = null;
        this.onerror = null;
        this.onmessage = null;
        window._mockWsLast = self;

        setTimeout(function () {
            if (self.onopen) self.onopen({ type: 'open' });
        }, 100);

        this._interval = setInterval(function () {
            if (self.readyState !== 1 || !self.onmessage) return;
            var typeRoll = Math.random();
            if (typeRoll < 0.55) {
                var ev = { id: 'evt_' + _r(10000, 99999), time: Date.now() / 1000, type: 'message', detail_type: _pick(['private', 'group']), platform: _pick(['qq', 'telegram', 'discord', 'kook']), sub_type: '', self_id: 'bot_001', user_id: _pick(USERS), group_id: '', alt_message: _pick(MSGS) };
                // 同步落进演示收件箱：选中的首会话滚动出"真实"消息
                var liveKey = _trDefs[0] ? _trDefs[0].platform + ':group:' + _trDefs[0].target_id : '';
                if (ev.group_id === '') { ev.platform = 'SnowLuma'; ev.detail_type = 'group'; ev.group_id = '630821131'; }
                var list0 = _trMsgs[liveKey] = _trMsgs[liveKey] || [];
                list0.push({ session_key: liveKey, event_id: 'evt_live_' + _r(10000, 99999), role: 'user', sender: ev.user_id, text: ev.alt_message, meta: { nickname: _pick(['小雪', '阿澈', 'Luna', '逐风']), self_id: 'bot_001' }, ts: Date.now() / 1000 });
                self.onmessage({ data: JSON.stringify({ type: 'event', data: ev }) });
            } else if (typeRoll < 0.7) {
                var ev2 = { id: 'evt_' + _r(10000, 99999), time: Date.now() / 1000, type: 'notice', detail_type: _pick(NOTICE_TYPES), platform: _pick(ADAPTERS), sub_type: '', self_id: 'bot_001', user_id: '', group_id: '', alt_message: '' };
                self.onmessage({ data: JSON.stringify({ type: 'event', data: ev2 }) });
            } else if (typeRoll < 0.85) {
                // Simulate real-time log streaming
                var logLevels = [
                    { level: 'TRACE', level_num: 5 },
                    { level: 'DEBUG', level_num: 10 },
                    { level: 'INFO', level_num: 20 },
                    { level: 'INFO', level_num: 20 },
                    { level: 'EVENT', level_num: 21 },
                    { level: 'WARNING', level_num: 30 },
                    { level: 'ERROR', level_num: 40 }
                ];
                var lvl = _pick(logLevels);
                var now = new Date();
                var ts = now.toISOString().slice(0, 19).replace('T', ' ');
                var logEntry = {
                    timestamp: ts,
                    level: lvl.level,
                    level_num: lvl.level_num,
                    module: _pick(LOG_MODULES),
                    message: _pick(LOG_MSGS)
                };
                self.onmessage({ data: JSON.stringify({ type: 'log_entry', data: logEntry }) });
            } else {
                var ev3 = { id: 'evt_' + _r(10000, 99999), time: Date.now() / 1000, type: 'meta', detail_type: 'heartbeat', platform: '', sub_type: '', self_id: '', user_id: '', group_id: '', alt_message: '' };
                self.onmessage({ data: JSON.stringify({ type: 'event', data: ev3 }) });
            }
        }, _r(2000, 6000));

        this.send = function (data) {
            try {
                var msg = JSON.parse(data);
                if (msg.type === 'pong') return;
            } catch (e) { }
        };

        this.close = function () {
            this.readyState = 3;
            clearInterval(this._interval);
            if (this.onclose) this.onclose({ type: 'close' });
        };
    };

    var _RealWebSocket = window.WebSocket;
    window.WebSocket = function (url) {
        if (url.indexOf('/ws') !== -1 || url.indexOf('/Dashboard/ws') !== -1) {
            return new window._mockWebSocket(url);
        }
        return new _RealWebSocket(url);
    };
    window.WebSocket.CONNECTING = 0;
    window.WebSocket.OPEN = 1;
    window.WebSocket.CLOSING = 2;
    window.WebSocket.CLOSED = 3;

    var _origXHR = window.XMLHttpRequest.prototype.open;
    window.XMLHttpRequest.prototype.open = function (method, url) {
        if (typeof url === 'string' && url.indexOf('/api/store/upload') !== -1) {
            var self = this;
            this._isMockUpload = true;
            setTimeout(function () {
                Object.defineProperty(self, 'readyState', { value: 4, writable: false });
                Object.defineProperty(self, 'status', { value: 200, writable: false });
                Object.defineProperty(self, 'responseText', { value: JSON.stringify({ success: true, task_id: 'mock_upload_' + _r(1000, 9999) }), writable: false });
                if (self.onload) self.onload();
            }, 500);
            return;
        }
        return _origXHR.apply(this, arguments);
    };

    window.__DEMO_MODE__ = true;
    window.__DEMO_TOKEN__ = DEMO_TOKEN;

    // Demo 登录页提示（applyI18n 会覆盖 authHint，需监听并恢复）：
    // 演示站点接受任意令牌，提示里再给一个“一键进入”，免得访客还得打字
    function _demoHintHTML() {
        return '<span>Demo 演示站点：输入任意令牌即可进入 · '
            + '<a href="#" id="demoOneClick" style="color:var(--accent);font-weight:600;text-decoration:none">一键进入 / One-click sign in</a></span>';
    }
    function _demoSignIn() {
        var input = document.getElementById('loginInput');
        if (input) input.value = 'demo-' + Math.random().toString(36).slice(2, 10);
        if (typeof doLogin === 'function') doLogin();
    }
    function _applyDemoHint() {
        var hint = document.getElementById('authHint');
        if (!hint) return;
        var app = document.querySelector('.app');
        if (app && app.classList.contains('authed')) return;
        if (hint.innerHTML.indexOf('demoOneClick') === -1) hint.innerHTML = _demoHintHTML();
        var btn = document.getElementById('demoOneClick');
        if (btn && !btn.__hooked) {
            btn.__hooked = true;
            btn.addEventListener('click', function (e) { e.preventDefault(); _demoSignIn(); });
        }
    }
    function _showDemoTokenHint() {
        var hint = document.getElementById('authHint');
        if (!hint) {
            setTimeout(_showDemoTokenHint, 200);
            return;
        }
        var input = document.getElementById('loginInput');
        if (input && !input.value) input.placeholder = '任意内容即可 / anything works';
        _applyDemoHint();
        if (window.MutationObserver && !hint.__demoObserver) {
            hint.__demoObserver = new MutationObserver(function () { _applyDemoHint(); });
            hint.__demoObserver.observe(hint, { childList: true, characterData: true, subtree: true });
        }
    }
    setTimeout(_showDemoTokenHint, 500);
    (function () {
        function _toggleDemoBanner() {
            var app = document.querySelector('.app');
            var banner = document.getElementById('demoBanner');
            if (!app || !banner) return;
            var show = app.classList.contains('authed');
            var dismissed = false;
            try { dismissed = sessionStorage.getItem('ep_demo_banner_dismissed') === '1'; } catch (e) {}
            banner.style.display = show && !dismissed ? 'flex' : 'none';
        }
        var _dismiss = document.getElementById('demoBannerDismiss');
        if (_dismiss && !_dismiss.__hooked) {
            _dismiss.__hooked = true;
            _dismiss.addEventListener('click', function () {
                try { sessionStorage.setItem('ep_demo_banner_dismissed', '1'); } catch (e) {}
                var b = document.getElementById('demoBanner');
                if (b) b.style.display = 'none';
            });
        }
        var _appEl = document.querySelector('.app');
        if (_appEl) {
            new MutationObserver(_toggleDemoBanner).observe(_appEl, { attributes: true, attributeFilter: ['class'] });
        } else {
            document.addEventListener('DOMContentLoaded', function () {
                var el = document.querySelector('.app');
                if (el) new MutationObserver(_toggleDemoBanner).observe(el, { attributes: true, attributeFilter: ['class'] });
            });
        }
    })();
})();
