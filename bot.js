let TelegramBot = require('node-telegram-bot-api');
if (TelegramBot.default) {
    TelegramBot = TelegramBot.default;
}
const mysql = require('mysql2/promise');
const cron = require('node-cron'); // Добавили модуль для таймера

const token = '8957971558:AAEaDLGM_dsMjWfhkkoI4CGMPG4STOWKuXU';
const bot = new TelegramBot(token, { polling: true });
const dbConfig = {
    host: 'localhost',
    user: 'root',
    password: '', 
    database: 'ChatBotTests' // Оставил твою базу данных
};

const pool = mysql.createPool(dbConfig);
bot.onText(/\/start/, (msg) => {
    bot.sendMessage(msg.chat.id, 'Привет, октагон!');
});

// ЗАДАЧА 2 - Команды help, site, creator

bot.onText(/\/help/, (msg) => {
    const helpText = `Список доступных команд:
/site - Получить ссылку на сайт Октагона
/creator - Узнать ФИО создателя бота
/randomItem - Получить случайный предмет из БД
/getItemByID {id} - Найти предмет по ID
/deleteItem {id} - Удалить предмет по ID
!qr {текст} - Создать QR-код
!webscr {ссылка} - Сделать скриншот сайта`;

    bot.sendMessage(msg.chat.id, helpText);
});

bot.onText(/\/site/, (msg) => {
    bot.sendMessage(msg.chat.id, 'Вот ссылка на сайт Октагона: https://octagon.top');
});

bot.onText(/\/creator/, (msg) => {
    bot.sendMessage(msg.chat.id, 'Создатель бота: Барлуков Михаил Михайлович');
});

// ЗАДАЧА 3 - Работа с БД

bot.onText(/\/randomItem/, async (msg) => {
    const chatId = msg.chat.id;
    try {
        const [rows] = await pool.execute('SELECT * FROM items ORDER BY RAND() LIMIT 1');
        const item = rows[0];
        bot.sendMessage(chatId, `(${item.id}) - ${item.name}: ${item.desc}`);
    } catch (error) {
        console.error(error);
    }
});

bot.onText(/\/deleteItem/, async (msg) => {
    const chatId = msg.chat.id;
    const parts = msg.text.split(' ');
    const id = parts[1];

    try {
        const [result] = await pool.execute('DELETE FROM items WHERE id = ?', [id]);
        if (result.affectedRows > 0) {
            bot.sendMessage(chatId, 'Удачно');
        } else {
            bot.sendMessage(chatId, 'Ошибка');
        }
    } catch (error) {
        console.error(error);
    }
});

bot.onText(/\/getItemByID/, async (msg) => {
    const chatId = msg.chat.id;
    const parts = msg.text.split(' ');
    const id = parts[1];

    try {
        const [rows] = await pool.execute('SELECT * FROM items WHERE id = ?', [id]);
        const item = rows[0];
        bot.sendMessage(chatId, `(${item.id}) - ${item.name}: ${item.desc}`);
    } catch (error) {
        console.error(error);
        bot.sendMessage(chatId, 'Ошибка при поиске предмета.');
    }
});

// ЗАДАЧА 4 - Команды (!qr и !webscr)

bot.onText(/^!qr(?:\s+(.+))?$/, (msg, match) => {
    const chatId = msg.chat.id;
    const text = match[1];
    if (!text) {
        return bot.sendMessage(chatId, 'Пример: !qr Привет');
    }

    // Использовал API для генерации QR
    const qrApiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(text)}`;

    bot.sendPhoto(chatId, qrApiUrl, { caption: `Ваш QR-код для: "${text}"` })
        .catch((error) => {
            console.error(error);
            bot.sendMessage(chatId, 'Не удалось сгенерировать QR-код.');
        });
});

bot.onText(/^!webscr(?:\s+(.+))?$/, (msg, match) => {
    const chatId = msg.chat.id;
    let url = match[1];

    if (!url) {
        return bot.sendMessage(chatId, 'Пример: !webscr google.com');
    }

    url = url.trim();
    if (!/^https?:\/\//i.test(url)) {
        url = 'https://' + url;
    }

    bot.sendMessage(chatId, 'Подождите немного...');

    // Использовал  Microlink API
    const screenshotApiUrl = `https://api.microlink.io/?url=${encodeURIComponent(url)}&screenshot=true&embed=screenshot.url`;

    bot.sendPhoto(chatId, screenshotApiUrl, { caption: `Скриншот сайта: ${url}` })
        .catch((error) => {
            console.error(error);
        });
});

// ЗАДАЧА 5  Активность и Таймер на 13:00

bot.on('message', async (msg) => {
    if (!msg.from || msg.from.is_bot) return;

    const userId = msg.from.id;
    const currentDate = new Date();

    try {
        const sql = `
            INSERT INTO Users (id, lastMessage) 
            VALUES (?, ?) 
            ON DUPLICATE KEY UPDATE lastMessage = ?
        `;
        await pool.execute(sql, [userId, currentDate, currentDate]);
    } catch (error) {
        console.error(error);
    }
});

cron.schedule('0 13 * * *', async () => {
    try {
        const [inactiveUsers] = await pool.execute(
            'SELECT id FROM Users WHERE lastMessage < NOW() - INTERVAL 2 DAY'
        );

        for (const user of inactiveUsers) {
            const [items] = await pool.execute('SELECT * FROM items ORDER BY RAND() LIMIT 1');
            
            if (items.length > 0) {
                const item = items[0];
                await bot.sendMessage(user.id, `(${item.id}) - ${item.name}: ${item.desc}`)
                    .catch(err => console.error(`Ошибка отправки пользователю ${user.id}:`, err.message));
            }
        }
    } catch (error) {
        console.error(error);
    }
}, {
    scheduled: true,
    timezone: "Europe/Moscow"
});