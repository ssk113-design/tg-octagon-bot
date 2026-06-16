const { Telegraf } = require('telegraf');
const mysql = require('mysql2/promise');
const token = '8957971558:AAEaDLGM_dsMjWfhkkoI4CGMPG4STOWKuXU';
const bot = new Telegraf(token);
const dbConfig = {
    host: 'localhost',
    user: 'root',
    password: '', 
    database: 'ChatBotTests' 
};
const pool = mysql.createPool(dbConfig);

bot.command('randomItem', async (ctx) => {
    try {
        const [rows] = await pool.execute('SELECT * FROM Items ORDER BY RAND() LIMIT 1');
        const item = rows[0];

        ctx.reply(`(${item.id}) - ${item.name}: ${item.desc}`);
    } catch (error) {
        console.error(error);
    }
});
bot.command('deleteItem', async (ctx) => {
    try {
        const parts = ctx.message.text.split(' ');
        const id = parts[1];
        const [result] = await pool.execute('DELETE FROM Items WHERE id = ?', [id]);

        if (result.affectedRows > 0) {
            ctx.reply('Удачно');
        } else {
            ctx.reply('Ошибка');
        }
    } catch (error) {
        console.error(error);
    }
});
bot.command('getItemByID', async (ctx) => {
    try {
        const parts = ctx.message.text.split(' ');
        const id = parts[1];
        const [rows] = await pool.execute('SELECT * FROM Items WHERE id = ?', [id]);
        const item = rows[0];
        
        ctx.reply(`(${item.id}) - ${item.name}: ${item.desc}`);
    } catch (error) {
        console.error(error);
    }
});
bot.launch().then(() => {});
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));