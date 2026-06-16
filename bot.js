let TelegramBot = require('node-telegram-bot-api');
const mysql = require('mysql2/promise');
const token = '8957971558:AAEaDLGM_dsMjWfhkkoI4CGMPG4STOWKuXU';
const bot = new TelegramBot(token, { polling: true });
const dbConfig = {
    host: 'localhost',
    user: 'root',
    password: '', 
    database: 'ChatBotTests'
};

const pool = mysql.createPool(dbConfig);

// ЗАДАЧА 1 - Приветствие в начале диалога

bot.onText(/\/start/, (msg) => {
    const chatId = msg.chat.id;
    bot.sendMessage(chatId, 'Привет, октагон!');
});

// ЗАДАЧА 2 - Команды help, site, creator

bot.onText(/\/help/, (msg) => {
    const chatId = msg.chat.id;
    const helpText = `Список доступных команд:
/site - Получить ссылку на сайт Октагона
/creator - Узнать ФИО создателя бота
/randomItem - Получить случайный предмет из БД
/getItemByID {id} - Найти предмет по ID
/deleteItem {id} - Удалить предмет по ID`;

    bot.sendMessage(chatId, helpText);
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
    }
});