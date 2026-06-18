let TelegramBot = require('node-telegram-bot-api');
if (TelegramBot.default) {
    TelegramBot = TelegramBot.default;
}
const { createCanvas } = require('canvas');
const { sequelize, User, Group, Subject, Task, Schedule } = require('./models');
const { Op } = require('sequelize');
const token = '8957971558:AAEaDLGM_dsMjWfhkkoI4CGMPG4STOWKuXU';
const bot = new TelegramBot(token, { polling: true });
const ADMIN_ID = 1154664732;

global.pendingSubs = new Map();
global.pendingSchedules = new Map();

sequelize.sync({ alter: true })
    .then(() => {
        console.log('✅ DB Connected & Synced');
        checkDeadlines();
    })
    .catch((error) => console.error(error));

function parseToDbDate(text) {
    const match = text.trim().match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/);
    if (!match) return null;
    let day = parseInt(match[1], 10);
    let month = parseInt(match[2], 10);
    let year = match[3] ? parseInt(match[3], 10) : new Date().getFullYear();
    if (day < 1 || day > 31 || month < 1 || month > 12) return null;
    return `${year}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
}

function formatToHumanDate(dateStr) {
    if (!dateStr) return 'Без даты';
    const d = new Date(dateStr);
    return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

const daysOfWeek = ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];

async function checkDeadlines() {
    try {
        const tasks = await Task.findAll({ where: { status: 'Active', deadline: { [Op.ne]: null } }, include: [Subject] });
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        for (const task of tasks) {
            const taskDate = new Date(task.deadline);
            const diffTime = taskDate - today;
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

            if (diffDays === 7 || (diffDays >= 0 && diffDays <= 3)) {
                if (task.isGlobal) {
                    const users = await User.findAll({ where: { groupId: task.Subject.groupId, notifications: true } });
                    for (const u of users) {
                        try {
                            await bot.sendMessage(u.telegramId, `⏰ **Дедлайн группы!**\n\nОсталось: ${diffDays} дн.\nЗадача: **${task.title}**\nПредмет: **${task.Subject.name}**\nСрок: ${formatToHumanDate(task.deadline)}`, { parse_mode: 'Markdown' });
                        } catch (e) {}
                    }
                } else {
                    const author = await User.findByPk(task.authorId);
                    if (author && author.notifications) {
                        try {
                            await bot.sendMessage(author.telegramId, `⏰ **Личный дедлайн!**\n\nОсталось: ${diffDays} дн.\nЗадача: **${task.title}**\nПредмет: **${task.Subject.name}**\nСрок: ${formatToHumanDate(task.deadline)}`, { parse_mode: 'Markdown' });
                        } catch (e) {}
                    }
                }
            }
        }
    } catch (error) {}
}

setInterval(checkDeadlines, 24 * 60 * 60 * 1000);

async function generateTasksImage(tasks) {
    const height = 150 + tasks.length * 60;
    const canvas = createCanvas(800, height < 300 ? 300 : height);
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#1e1e1e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 36px Arial';
    ctx.fillText('📅 Ваши дедлайны', 40, 60);

    ctx.strokeStyle = '#444444';
    ctx.beginPath();
    ctx.moveTo(40, 80);
    ctx.lineTo(760, 80);
    ctx.stroke();

    let y = 140;
    tasks.forEach((task, index) => {
        ctx.fillStyle = '#4CAF50';
        ctx.font = 'bold 24px Arial';
        ctx.fillText(formatToHumanDate(task.deadline), 40, y);

        ctx.fillStyle = '#ffcc00';
        ctx.font = 'bold 24px Arial';
        const subjName = task.Subject ? task.Subject.name : 'Неизвестно';
        ctx.fillText(`[${subjName}]`, 200, y);

        ctx.fillStyle = '#ffffff';
        ctx.font = '24px Arial';
        ctx.fillText(task.title.length > 30 ? task.title.substring(0, 30) + '...' : task.title, 400, y);

        y += 60;
    });

    return canvas.toBuffer('image/png');
}

bot.on('message', async (msg) => {
    const chatId = msg.chat.id;
    const text = msg.text;
    if (!text || msg.from.is_bot) return;
    try {
        let [user] = await User.findOrCreate({
            where: { telegramId: chatId },
            defaults: { role: chatId === ADMIN_ID ? 'Admin' : 'Student' }
        });
        if (chatId === ADMIN_ID && user.role !== 'Admin') {
            user.role = 'Admin';
            await user.save();
        }

        if (text === '/start') {
            if (!user.groupId) {
                await bot.sendMessage(chatId, 'Привет! Я бот-помощник дедлайнов. Для начала выберите вашу группу:', { reply_markup: { keyboard: [['❌ Отмена']], resize_keyboard: true } });
                return showGroupSelection(chatId, 0);
            }
            return bot.sendMessage(chatId, 'Привет! Выбери действие из меню ниже.', { reply_markup: { keyboard: getMainKeyboard(user.role), resize_keyboard: true } });
        }

        if (text === '❌ Отмена') {
            if (['WAITING_FOR_TASK_TITLE', 'WAITING_FOR_TASK_DEADLINE'].includes(user.state)) {
                await Task.destroy({ where: { authorId: chatId, status: 'Active', deadline: null } });
            }
            user.state = 'IDLE';
            await user.save();
            return bot.sendMessage(chatId, 'Действие отменено.', { reply_markup: { keyboard: getMainKeyboard(user.role), resize_keyboard: true } });
        }

        switch (user.state) {
            case 'WAITING_FOR_GROUP_NAME':
                await handleAddingGroup(chatId, text, user);
                break;
            case 'WAITING_FOR_NEW_SUBJECT':
                await handleAddingSubject(chatId, text, user);
                break;
            case 'WAITING_FOR_TASK_TITLE':
                await handleTaskTitle(chatId, text, user);
                break;
            case 'WAITING_FOR_TASK_DEADLINE':
                await handleTaskDeadline(chatId, text, user);
                break;
            case 'WAITING_FOR_ADMIN_USER_ID':
                await handleAdminUserIdInput(chatId, text, user);
                break;
            case 'WAITING_FOR_BROADCAST':
                await handleCuratorBroadcast(chatId, text, user);
                break;
            case 'WAITING_FOR_SCHEDULE_TIME':
                await handleScheduleTime(chatId, text, user);
                break;
            case 'IDLE':
            default:
                await handleStandardCommands(chatId, text, user);
                break;
        }
    } catch (error) {
        console.error(error);
    }
});

async function showGroupSelection(chatId, page) {
    const limit = 5;
    const offset = page * limit;
    const { count, rows: activeGroups } = await Group.findAndCountAll({ where: { status: 'Active' }, limit, offset });
    if (count === 0) return bot.sendMessage(chatId, 'Нет активных групп! Вы можете добавить новую.');
    const buttons = activeGroups.map(g => [{ text: g.name, callback_data: `setgroup_${g.id}` }]);
    const navRow = [];
    if (page > 0) navRow.push({ text: '⬅️', callback_data: `grouppage_${page - 1}` });
    if (offset + limit < count) navRow.push({ text: '➡️', callback_data: `grouppage_${page + 1}` });
    if (navRow.length > 0) buttons.push(navRow);
    await bot.sendMessage(chatId, 'Выберите группу:', { reply_markup: { inline_keyboard: buttons } });
}

bot.on('callback_query', async (query) => {
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;
    const data = query.data;
    try {
        if (data.startsWith('approve_') || data.startsWith('reject_')) {
            if (chatId !== ADMIN_ID) return;
            const [action, groupId] = data.split('_');
            const group = await Group.findByPk(groupId);
            if (!group) return;
            if (action === 'approve') {
                group.status = 'Active'; await group.save();
                await Subject.findOrCreate({ where: { name: 'Общее', groupId: group.id } });
                await bot.editMessageText(`✅ Группа "${group.name}" одобрена!`, { chat_id: chatId, message_id: messageId });
            } else {
                await group.destroy();
                await bot.editMessageText(`❌ Заявка "${group.name}" отклонена.`, { chat_id: chatId, message_id: messageId });
            }
            return bot.answerCallbackQuery(query.id);
        }

        if (data === 'choose_group' || data.startsWith('grouppage_')) {
            const page = data.startsWith('grouppage_') ? parseInt(data.split('_')[1], 10) : 0;
            const limit = 5;
            const offset = page * limit;
            const { count, rows: activeGroups } = await Group.findAndCountAll({ where: { status: 'Active' }, limit, offset });
            const buttons = activeGroups.map(g => [{ text: g.name, callback_data: `setgroup_${g.id}` }]);
            const navRow = [];
            if (page > 0) navRow.push({ text: '⬅️ Назад', callback_data: `grouppage_${page - 1}` });
            if (offset + limit < count) navRow.push({ text: 'Вперед ➡️', callback_data: `grouppage_${page + 1}` });
            if (navRow.length > 0) buttons.push(navRow);
            await bot.editMessageText('Выберите группу:', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: buttons } });
            return bot.answerCallbackQuery(query.id);
        }

        if (data.startsWith('setgroup_')) {
            const groupId = data.split('_')[1];
            const currentUser = await User.findByPk(chatId);
            currentUser.groupId = groupId; await currentUser.save();
            const group = await Group.findByPk(groupId);
            bot.sendMessage(chatId, `✅ Вы привязаны к группе: **${group.name}**!`, { parse_mode: 'Markdown', reply_markup: { keyboard: getMainKeyboard(currentUser.role), resize_keyboard: true } });
            return bot.deleteMessage(chatId, messageId).catch(()=>{});
        }

        if (data === 'toggle_notif') {
            const u = await User.findByPk(chatId);
            u.notifications = !u.notifications;
            await u.save();
            const gr = u.groupId ? await Group.findByPk(u.groupId) : null;
            const groupName = gr ? gr.name : 'Не выбрана';
            await bot.editMessageText(`🛠 **Ваш профиль:**\n\n👤 Роль: ${u.role}\n📁 Группа: ${groupName}\n🔔 Уведомления: ${u.notifications ? 'Вкл' : 'Выкл'}`, {
                chat_id: chatId, message_id: messageId, parse_mode: 'Markdown',
                reply_markup: {
                    inline_keyboard: [
                        [{ text: '📁 Выбрать группу', callback_data: 'choose_group' }],
                        [{ text: u.notifications ? '🔕 Выключить уведомления' : '🔔 Включить уведомления', callback_data: 'toggle_notif' }]
                    ]
                }
            });
            return bot.answerCallbackQuery(query.id);
        }

        if (data === 'add_task') {
            const currentUser = await User.findByPk(chatId);
            if (!currentUser.groupId) return bot.answerCallbackQuery(query.id, { text: 'Выберите группу в Настройках!', show_alert: true });
            await sendSubjectSelection(chatId, currentUser.groupId);
            return bot.answerCallbackQuery(query.id);
        }

        if (data === 'add_new_subject_btn') {
            const currentUser = await User.findByPk(chatId);
            currentUser.state = 'WAITING_FOR_NEW_SUBJECT'; await currentUser.save();
            await bot.sendMessage(chatId, '📚 Введите название нового предмета:', { reply_markup: { keyboard: [['❌ Отмена']], resize_keyboard: true } });
            return bot.answerCallbackQuery(query.id);
        }

        if (data === 'manage_subjects_del') {
            const currentUser = await User.findByPk(chatId);
            if (currentUser.role !== 'Admin' && currentUser.role !== 'Curator') return;
            const subjects = await Subject.findAll({ where: { groupId: currentUser.groupId } });
            if (subjects.length === 0) return bot.answerCallbackQuery(query.id, { text: 'Нет предметов для удаления.', show_alert: true });
            
            const buttons = subjects.map(s => [{ text: `❌ ${s.name}`, callback_data: `delsub_${s.id}` }]);
            buttons.push([{ text: '« Назад', callback_data: 'add_task' }]);
            
            await bot.editMessageText('🗑 Выберите предмет для удаления:', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: buttons } });
            return bot.answerCallbackQuery(query.id);
        }

        if (data.startsWith('delsub_')) {
            if (chatId !== ADMIN_ID) {
                const u = await User.findByPk(chatId);
                if (u.role !== 'Curator') return;
            }
            const subId = data.split('_')[1];
            await Subject.destroy({ where: { id: subId } });
            await bot.answerCallbackQuery(query.id, { text: 'Предмет удален!' });
            return bot.deleteMessage(chatId, messageId).catch(()=>{});
        }
    
        if (data.startsWith('appsub_')) {
            if (chatId !== ADMIN_ID) return;
            const [_, action, reqId] = data.split('_');
            if (!global.pendingSubs.has(reqId)) return;
            const req = global.pendingSubs.get(reqId);
            global.pendingSubs.delete(reqId);
            if (action === 'yes') {
                await Subject.create({ name: req.name, groupId: req.groupId });
                await bot.editMessageText(`✅ Предмет "${req.name}" одобрен.`, { chat_id: chatId, message_id: messageId });
                await bot.sendMessage(req.userId, `🎉 Предмет "${req.name}" добавлен!`);
            } else {
                await bot.editMessageText(`❌ Предмет "${req.name}" отклонен.`, { chat_id: chatId, message_id: messageId });
            }
            return bot.answerCallbackQuery(query.id);
        }

        if (data.startsWith('selectsub_')) {
            const subjectId = data.split('_')[1];
            await Task.create({ title: 'ЧЕРНОВИК', authorId: chatId, subjectId: subjectId, isGlobal: false });
            const currentUser = await User.findByPk(chatId);
            currentUser.state = 'WAITING_FOR_TASK_TITLE'; await currentUser.save();
            await bot.sendMessage(chatId, '✍️ Введите название или текст задания:', { reply_markup: { keyboard: [['❌ Отмена']], resize_keyboard: true } });
            return bot.answerCallbackQuery(query.id);
        }

        if (data.startsWith('tasktype_')) {
            const [_, type, taskId] = data.split('_');
            const task = await Task.findByPk(taskId);
            if (!task) return;
            if (type === 'personal') {
                await bot.editMessageText(`🔒 Задача сохранена как личная!`, { chat_id: chatId, message_id: messageId });
            } else if (type === 'group') {
                const currentUser = await User.findByPk(chatId);
                if (currentUser.role === 'Admin' || currentUser.role === 'Curator') {
                    task.isGlobal = true; await task.save();
                    await bot.editMessageText(`📢 Задача мгновенно опубликована для всей группы!`, { chat_id: chatId, message_id: messageId });
                } else {
                    await bot.editMessageText(`⏳ Запрос на групповую задачу отправлен Администратору!`, { chat_id: chatId, message_id: messageId });
                    await bot.sendMessage(ADMIN_ID, `🔔 Запрос на ГРУППОВУЮ задачу:\n📌 **${task.title}**\n📅 Срок: ${formatToHumanDate(task.deadline)}`, {
                        parse_mode: 'Markdown',
                        reply_markup: {
                            inline_keyboard: [
                                [{ text: '✅ Одобрить', callback_data: `globalapp_${task.id}` }, { text: '❌ Оставить личной', callback_data: `globalrej_${task.id}` }]
                            ]
                        }
                    });
                }
            }
            return bot.answerCallbackQuery(query.id);
        }

        if (data.startsWith('globalapp_') || data.startsWith('globalrej_')) {
            if (chatId !== ADMIN_ID) return;
            const [action, taskId] = data.split('_');
            const task = await Task.findByPk(taskId);
            if (!task) return;
            if (action === 'globalapp') {
                task.isGlobal = true; await task.save();
                await bot.editMessageText(`✅ Задача одобрена для группы.`, { chat_id: chatId, message_id: messageId });
            } else {
                await bot.editMessageText(`❌ Задача осталась личной у автора.`, { chat_id: chatId, message_id: messageId });
            }
            return bot.answerCallbackQuery(query.id);
        }

        if (data.startsWith('complete_')) {
            const taskId = data.split('_')[1];
            const task = await Task.findByPk(taskId);
            if (!task) return bot.answerCallbackQuery(query.id, { text: 'Уже выполнена.', show_alert: true });
            task.status = 'Done'; await task.save();
            await bot.answerCallbackQuery(query.id, { text: 'Выполнено!' });
            return bot.deleteMessage(chatId, messageId).catch(()=>{});
        }

        if (data === 'role_by_id') {
            const currentUser = await User.findByPk(chatId);
            currentUser.state = 'WAITING_FOR_ADMIN_USER_ID'; await currentUser.save();
            await bot.editMessageText('🔢 Введите Telegram ID пользователя:', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [[{ text: '❌ Отмена', callback_data: 'cancel_role_menu' }]] } });
            return bot.answerCallbackQuery(query.id);
        }

        if (data === 'role_by_group') {
            const groups = await Group.findAll({ where: { status: 'Active' } });
            const buttons = groups.map(g => [{ text: `Группа: ${g.name}`, callback_data: `admin_view_group_users_${g.id}` }]);
            buttons.push([{ text: '« Отмена', callback_data: 'cancel_role_menu' }]);
            await bot.editMessageText('📁 Выберите группу:', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: buttons } });
            return bot.answerCallbackQuery(query.id);
        }

        if (data.startsWith('admin_view_group_users_')) {
            const groupId = data.split('_')[3];
            const users = await User.findAll({ where: { groupId: groupId } });
            const buttons = users.map(u => [{ text: `ID: ${u.telegramId} [${u.role}]`, callback_data: `admin_select_user_${u.telegramId}` }]);
            buttons.push([{ text: '« Назад', callback_data: 'role_by_group' }]);
            await bot.editMessageText('👤 Выберите пользователя:', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: buttons } });
            return bot.answerCallbackQuery(query.id);
        }

        if (data.startsWith('admin_select_user_')) {
            const targetId = data.split('_')[3];
            const buttons = [
                [{ text: '👤 Студент', callback_data: `save_role_Student_${targetId}` }],
                [{ text: '👑 Куратор', callback_data: `save_role_Curator_${targetId}` }]
            ];
            await bot.editMessageText(`Выбор роли для **${targetId}**:`, { chat_id: chatId, message_id: messageId, parse_mode: 'Markdown', reply_markup: { inline_keyboard: buttons } });
            return bot.answerCallbackQuery(query.id);
        }

        if (data.startsWith('save_role_')) {
            const [_, __, newRole, targetId] = data.split('_');
            const targetUser = await User.findByPk(targetId);
            if (!targetUser) return;
            targetUser.role = newRole; await targetUser.save();
            await bot.editMessageText(`✅ Роль изменена на: *${newRole}*`, { chat_id: chatId, message_id: messageId, parse_mode: 'Markdown' });
            bot.sendMessage(targetId, `🔔 Ваша новая роль: **${newRole}**. Перезапустите бота /start.`, { reply_markup: { keyboard: getMainKeyboard(newRole), resize_keyboard: true } });
            return bot.answerCallbackQuery(query.id);
        }

        if (data === 'cancel_role_menu') {
            const currentUser = await User.findByPk(chatId);
            if (currentUser) {
                currentUser.state = 'IDLE';
                await currentUser.save();
            }
            await bot.editMessageText('Управление ролями закрыто.', { chat_id: chatId, message_id: messageId });
            return bot.answerCallbackQuery(query.id);
        }

        if (data.startsWith('sched_day_')) {
            const dayIdx = parseInt(data.split('_')[2], 10);
            const user = await User.findByPk(chatId);
            const schedules = await Schedule.findAll({ where: { groupId: user.groupId, dayOfWeek: dayIdx }, include: [Subject], order: [['time', 'ASC']] });
            let text = `📅 **${daysOfWeek[dayIdx]}**\n\n`;
            if (schedules.length === 0) text += 'Занятий нет.';
            else schedules.forEach(s => text += `⏰ ${s.time} - ${s.Subject.name}\n`);
            
            const buttons = [[{ text: '« Назад', callback_data: 'sched_main' }]];
            if (user.role === 'Admin' || user.role === 'Curator') {
                buttons.unshift([{ text: '➕ Добавить занятие', callback_data: `sched_add_${dayIdx}` }]);
            }
            await bot.editMessageText(text, { chat_id: chatId, message_id: messageId, parse_mode: 'Markdown', reply_markup: { inline_keyboard: buttons } });
            return bot.answerCallbackQuery(query.id);
        }

        if (data === 'sched_main') {
            const buttons = daysOfWeek.map((day, index) => [{ text: day, callback_data: `sched_day_${index}` }]);
            await bot.editMessageText('📅 Выберите день недели:', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: buttons } });
            return bot.answerCallbackQuery(query.id);
        }

        if (data.startsWith('sched_add_')) {
            const dayIdx = parseInt(data.split('_')[2], 10);
            const user = await User.findByPk(chatId);
            const subjects = await Subject.findAll({ where: { groupId: user.groupId } });
            if (subjects.length === 0) return bot.answerCallbackQuery(query.id, { text: 'Сначала добавьте предметы!', show_alert: true });
            
            const buttons = subjects.map(s => [{ text: s.name, callback_data: `sched_sub_${dayIdx}_${s.id}` }]);
            await bot.editMessageText('📚 Выберите предмет для расписания:', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: buttons } });
            return bot.answerCallbackQuery(query.id);
        }

        if (data.startsWith('sched_sub_')) {
            const parts = data.split('_');
            const dayIdx = parseInt(parts[2], 10);
            const subId = parseInt(parts[3], 10);
            const user = await User.findByPk(chatId);
            
            global.pendingSchedules.set(chatId, { dayOfWeek: dayIdx, subjectId: subId, groupId: user.groupId });
            user.state = 'WAITING_FOR_SCHEDULE_TIME'; await user.save();
            await bot.sendMessage(chatId, '⏰ Введите время занятия (например, 08:30):', { reply_markup: { keyboard: [['❌ Отмена']], resize_keyboard: true } });
            return bot.answerCallbackQuery(query.id);
        }

    } catch (error) {
        console.error(error);
    }
});

async function handleStandardCommands(chatId, text, user) {
    if (text === '➕ Добавить группу') {
        user.state = 'WAITING_FOR_GROUP_NAME'; await user.save();
        return bot.sendMessage(chatId, 'Введите название группы, которую вы хотите добавить (например, мИПСР-24-1):', { reply_markup: { keyboard: [['❌ Отмена']], resize_keyboard: true } });
    }
    if (text === '⏳ Ожидают добавления' && user.role === 'Admin') {
        const pendingGroups = await Group.findAll({ where: { status: 'Pending' } });
        if (pendingGroups.length === 0) return bot.sendMessage(chatId, 'Заявок нет.');
        for (const group of pendingGroups) {
            await bot.sendMessage(chatId, `Группа: **${group.name}**`, {
                parse_mode: 'Markdown',
                reply_markup: { inline_keyboard: [[{ text: '✅ Одобрить', callback_data: `approve_${group.id}` }, { text: '❌ Отклонить', callback_data: `reject_${group.id}` }]] }
            });
        }
        return;
    }
    if (text === '👥 Роли' && user.role === 'Admin') {
        return bot.sendMessage(chatId, '🛠 **Управление ролями:**', {
            reply_markup: { inline_keyboard: [[{ text: '🔢 По ID', callback_data: 'role_by_id' }], [{ text: '📁 По группе', callback_data: 'role_by_group' }]] }
        });
    }
    if (text === '📢 Объявление группе' && (user.role === 'Admin' || user.role === 'Curator')) {
        if (!user.groupId) return bot.sendMessage(chatId, '⚠️ Нет группы!');
        user.state = 'WAITING_FOR_BROADCAST'; await user.save();
        return bot.sendMessage(chatId, '✍️ Введите текст объявления:', { reply_markup: { keyboard: [['❌ Отмена']], resize_keyboard: true } });
    }
    if (text === '⚙️ Настройки') {
        let groupName = 'Не выбрана ⚠️';
        if (user.groupId) {
            const gr = await Group.findByPk(user.groupId);
            if (gr) groupName = gr.name;
        }
        return bot.sendMessage(chatId, `🛠 **Ваш профиль:**\n\n👤 Роль: ${user.role}\n📁 Группа: ${groupName}\n🔔 Уведомления: ${user.notifications ? 'Вкл' : 'Выкл'}`, {
            parse_mode: 'Markdown',
            reply_markup: { inline_keyboard: [
                [{ text: '📁 Выбрать группу', callback_data: 'choose_group' }],
                [{ text: user.notifications ? '🔕 Выключить уведомления' : '🔔 Включить уведомления', callback_data: 'toggle_notif' }]
            ] }
        });
    }
    if (text === '📅 Расписание') {
        if (!user.groupId) return bot.sendMessage(chatId, '⚠️ Выберите группу в Настройках!');
        const buttons = daysOfWeek.map((day, index) => [{ text: day, callback_data: `sched_day_${index}` }]);
        return bot.sendMessage(chatId, '📅 Выберите день недели:', { reply_markup: { inline_keyboard: buttons } });
    }
    if (text === '📚 Мои Задачи') {
        if (!user.groupId) return bot.sendMessage(chatId, '⚠️ Выберите группу в Настройках!');
        const subjects = await Subject.findAll({ where: { groupId: user.groupId } });
        const subjectIds = subjects.map(s => s.id);
        const tasks = await Task.findAll({
            where: {
                status: 'Active',
                [Op.or]: [{ authorId: chatId }, { [Op.and]: [{ subjectId: subjectIds }, { isGlobal: true }] }]
            },
            include: [Subject],
            order: [['deadline', 'ASC']]
        });
        
        if (tasks.length === 0) {
            return bot.sendMessage(chatId, '📅 **Список пуст!**', { reply_markup: { inline_keyboard: [[{ text: '➕ Добавить задачу', callback_data: 'add_task' }]] } });
        }

        const imageBuffer = await generateTasksImage(tasks);
        const inlineKeyboard = [];
        tasks.forEach((task, index) => {
            inlineKeyboard.push([{ text: `✅ Выполнить №${index + 1} (${task.title.substring(0, 15)}...)`, callback_data: `complete_${task.id}` }]);
        });
        inlineKeyboard.push([{ text: '➕ Добавить задачу', callback_data: 'add_task' }]);
        
        return bot.sendPhoto(chatId, imageBuffer, { reply_markup: { inline_keyboard: inlineKeyboard } });
    }
}

async function sendSubjectSelection(chatId, groupId) {
    const user = await User.findByPk(chatId);
    const subjects = await Subject.findAll({ where: { groupId: groupId } });
    const buttons = subjects.map(s => [{ text: s.name, callback_data: `selectsub_${s.id}` }]);
    buttons.push([{ text: '➕ Добавить предмет', callback_data: 'add_new_subject_btn' }]);
    
    if (user.role === 'Admin' || user.role === 'Curator') {
        buttons.push([{ text: '🗑 Удалить предмет', callback_data: 'manage_subjects_del' }]);
    }
    
    await bot.sendMessage(chatId, '📚 Выберите предмет:', { reply_markup: { inline_keyboard: buttons } });
}

async function handleAddingGroup(chatId, groupName, user) {
    await Group.create({ name: groupName.trim(), status: 'Pending' });
    user.state = 'IDLE'; await user.save();
    bot.sendMessage(chatId, '🎉 Заявка отправлена!', { reply_markup: { keyboard: getMainKeyboard(user.role), resize_keyboard: true } });
}

async function handleAddingSubject(chatId, subjectName, user) {
    user.state = 'IDLE'; await user.save();
    if (user.role === 'Admin' || user.role === 'Curator') {
        await Subject.create({ name: subjectName.trim(), groupId: user.groupId });
        await bot.sendMessage(chatId, `✅ Предмет добавлен!`, { reply_markup: { keyboard: getMainKeyboard(user.role), resize_keyboard: true } });
        await sendSubjectSelection(chatId, user.groupId);
    } else {
        const reqId = Date.now().toString();
        global.pendingSubs.set(reqId, { name: subjectName.trim(), groupId: user.groupId, userId: chatId });
        await bot.sendMessage(chatId, `⏳ Запрос отправлен на модерацию.`, { reply_markup: { keyboard: getMainKeyboard(user.role), resize_keyboard: true } });
        await bot.sendMessage(ADMIN_ID, `🔔 Запрос на предмет: **${subjectName}**`, {
            parse_mode: 'Markdown',
            reply_markup: { inline_keyboard: [[{ text: '✅ Одобрить', callback_data: `appsub_yes_${reqId}` }, { text: '❌ Отклонить', callback_data: `appsub_no_${reqId}` }]] }
        });
    }
}

async function handleTaskTitle(chatId, text, user) {
    const draft = await Task.findOne({ where: { authorId: chatId, title: 'ЧЕРНОВИК', status: 'Active' }, order: [['createdAt', 'DESC']] });
    if (draft) { draft.title = text.trim(); await draft.save(); }
    user.state = 'WAITING_FOR_TASK_DEADLINE'; await user.save();
    return bot.sendMessage(chatId, '📅 Введите дату (например: 25.06 или 25.06.2025):');
}

async function handleTaskDeadline(chatId, text, user) {
    const dbDate = parseToDbDate(text);
    if (!dbDate) return bot.sendMessage(chatId, '❌ Неверный формат! Напишите: 28.06');
    const draft = await Task.findOne({ where: { authorId: chatId, deadline: null, status: 'Active' }, order: [['createdAt', 'DESC']] });
    if (draft) {
        draft.deadline = dbDate; await draft.save();
        user.state = 'IDLE'; await user.save();
        
        await bot.sendMessage(chatId, '✅ Дата дедлайна принята.', { 
            reply_markup: { keyboard: getMainKeyboard(user.role), resize_keyboard: true } 
        });
        
        return bot.sendMessage(chatId, '👥 Выберите видимость задачи:', {
            reply_markup: {
                inline_keyboard: [
                    [{ text: '🔒 Личная', callback_data: `tasktype_personal_${draft.id}` }],
                    [{ text: '📢 Для группы', callback_data: `tasktype_group_${draft.id}` }]
                ]
            }
        });
    }
}

async function handleAdminUserIdInput(chatId, text, user) {
    const targetId = parseInt(text.trim(), 10);
    if (isNaN(targetId)) return bot.sendMessage(chatId, '❌ Введите число (или нажмите "❌ Отмена"):', { reply_markup: { keyboard: [['❌ Отмена']], resize_keyboard: true } });
    const targetUser = await User.findByPk(targetId);
    if (!targetUser) return bot.sendMessage(chatId, '❌ Пользователь не найден. Попробуйте другой ID:', { reply_markup: { keyboard: [['❌ Отмена']], resize_keyboard: true } });
    
    user.state = 'IDLE'; await user.save();
    
    await bot.sendMessage(chatId, `✅ Пользователь с ID ${targetId} найден.`, { 
        reply_markup: { keyboard: getMainKeyboard(user.role), resize_keyboard: true } 
    });
    
    return bot.sendMessage(chatId, `Выберите новую роль для него:`, {
        reply_markup: { inline_keyboard: [
            [{ text: '👤 Студент', callback_data: `save_role_Student_${targetId}` }], 
            [{ text: '👑 Куратор', callback_data: `save_role_Curator_${targetId}` }]
        ] }
    });
}

async function handleCuratorBroadcast(chatId, text, user) {
    const groupUsers = await User.findAll({ where: { groupId: user.groupId } });
    user.state = 'IDLE'; await user.save();
    bot.sendMessage(chatId, `🚀 Рассылка начата...`, { reply_markup: { keyboard: getMainKeyboard(user.role), resize_keyboard: true } });
    for (const member of groupUsers) {
        try { await bot.sendMessage(member.telegramId, `📢 **Объявление:**\n\n${text}`, { parse_mode: 'Markdown' }); } catch (err) {}
    }
    return bot.sendMessage(chatId, `✅ Рассылка завершена!`);
}

async function handleScheduleTime(chatId, text, user) {
    const data = global.pendingSchedules.get(chatId);
    if (!data) {
        user.state = 'IDLE'; await user.save();
        return bot.sendMessage(chatId, 'Ошибка расписания.', { reply_markup: { keyboard: getMainKeyboard(user.role), resize_keyboard: true } });
    }
    await Schedule.create({ dayOfWeek: data.dayOfWeek, subjectId: data.subjectId, groupId: data.groupId, time: text.trim() });
    global.pendingSchedules.delete(chatId);
    user.state = 'IDLE'; await user.save();
    return bot.sendMessage(chatId, '✅ Занятие успешно добавлено в расписание!', { reply_markup: { keyboard: getMainKeyboard(user.role), resize_keyboard: true } });
}

function getMainKeyboard(role) {
    const keyboard = [['📚 Мои Задачи', '📅 Расписание'], ['⚙️ Настройки', '➕ Добавить группу']];
    if (role === 'Admin') {
        keyboard.push(['⏳ Ожидают добавления', '👥 Роли']);
        keyboard.push(['📢 Объявление группе']);
    } else if (role === 'Curator') {
        keyboard.push(['📢 Объявление группе']);
    }
    return keyboard;
}