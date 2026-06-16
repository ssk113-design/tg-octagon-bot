const { Telegraf } = require('telegraf');
const token = '8957971558:AAEaDLGM_dsMjWfhkkoI4CGMPG4STOWKuXU';
const bot = new Telegraf(token);

bot.command('help', (ctx) => {
    const helpText = `Список доступных команд:
/site - Получить ссылку на сайт Октагона
/creator - Узнать ФИО создателя бота`;
    ctx.reply(helpText);
});

bot.command('site', (ctx) => {
    ctx.reply('Вот ссылка на сайт Октагона: https://octagon.top');
});

bot.command('creator', (ctx) => {
    ctx.reply('Создатель бота: Барлуков Михаил Михайлович');
});

bot.launch().then(() => {
    console.log('Бот успешно запущен и обрабатывает команды...');
});

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));