let TelegramBot = require('node-telegram-bot-api');
if (TelegramBot.default) {
    TelegramBot = TelegramBot.default;
}
const token = '8957971558:AAEaDLGM_dsMjWfhkkoI4CGMPG4STOWKuXU';
const bot = new TelegramBot(token, { polling: true });

console.log('Бот-переводчик успешно запущен и готов к работе!');
bot.onText(/\/start/, (msg) => {
    bot.sendMessage(msg.chat.id, 'Привет, октагон! Я твой бот-переводчик. Напиши /help, чтобы увидеть список доступных команд.');
});

// (help, site, creator)

bot.onText(/\/help/, (msg) => {
    const helpText = `Список доступных команд:
/site - Получить ссылку на сайт Октагона
/creator - Узнать ФИО создателя бота
!tr {текст} - Перевести текст (Русский <-> Английский)`;
    bot.sendMessage(msg.chat.id, helpText);
});
bot.onText(/\/site/, (msg) => {
    bot.sendMessage(msg.chat.id, 'Вот ссылка на сайт Октагона: https://octagon.top');
});
bot.onText(/\/creator/, (msg) => {
    bot.sendMessage(msg.chat.id, 'Создатель бота: Барлуков Михаил Михайлович');
});

// ФУНКЦИОНАЛ ПЕРЕВОДЧИКА

bot.onText(/^!tr(?:\s+(.+))?$/, async (msg, match) => {
    const chatId = msg.chat.id;
    const textToTranslate = match[1];
    if (!textToTranslate) {
        return bot.sendMessage(chatId, 'Пожалуйста, укажите текст для перевода.\nПример: !tr Hello world или !tr Привет мир');
    }
    const targetLang = /[а-яё]/i.test(textToTranslate) ? 'en' : 'ru';
    
    // Использовал Google Translate API
    const translateUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t&q=${encodeURIComponent(textToTranslate)}`;

    try {
        const response = await fetch(translateUrl);
        if (!response.ok) throw new Error('Ошибка сети API');
        const data = await response.json();
        const translatedText = data[0].map(item => item[0]).join('');
        const replyLanguage = targetLang === 'en' ? 'Английский' : 'Русский';
        bot.sendMessage(chatId, `**Результат перевода (${replyLanguage}):**\n${translatedText}`, { parse_mode: 'Markdown' });

    } catch (error) {
        console.error('Ошибка перевода:', error);
        bot.sendMessage(chatId, 'Извините, не удалось выполнить перевод. Попробуйте позже.');
    }
});

// Диагностика ошибок подключения
bot.on('polling_error', (error) => {
    console.log('---> [Ошибка подключения] <---');
    console.log('Код:', error.code);
    console.log('Сообщение:', error.message);
});