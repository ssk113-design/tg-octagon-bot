const { Sequelize, DataTypes } = require('sequelize');

const sequelize = new Sequelize('ChatBotTests', 'root', '', {
    host: 'localhost',
    dialect: 'mysql',
    logging: false,
});

const Group = sequelize.define('Group', {
    name: { type: DataTypes.STRING, allowNull: false },
    status: { type: DataTypes.ENUM('Active', 'Pending'), defaultValue: 'Pending' }
});

const User = sequelize.define('User', {
    telegramId: { type: DataTypes.BIGINT, primaryKey: true, allowNull: false },
    role: { type: DataTypes.ENUM('Admin', 'Curator', 'Student'), defaultValue: 'Student' },
    state: { type: DataTypes.STRING, defaultValue: 'IDLE' },
    notifications: { type: DataTypes.BOOLEAN, defaultValue: true }
});

const Subject = sequelize.define('Subject', {
    name: { type: DataTypes.STRING, allowNull: false }
});

const Task = sequelize.define('Task', {
    title: { type: DataTypes.STRING, allowNull: false },
    description: { type: DataTypes.TEXT },
    deadline: { type: DataTypes.DATEONLY },
    isGlobal: { type: DataTypes.BOOLEAN, defaultValue: false },
    status: { type: DataTypes.ENUM('Active', 'Done'), defaultValue: 'Active' }
});

const Schedule = sequelize.define('Schedule', {
    dayOfWeek: { type: DataTypes.INTEGER, allowNull: false },
    time: { type: DataTypes.STRING, allowNull: false }
});

// Кто к кому относится

Group.hasMany(User, { foreignKey: 'groupId' });
User.belongsTo(Group, { foreignKey: 'groupId' });

Group.hasMany(Subject, { foreignKey: 'groupId' });
Subject.belongsTo(Group, { foreignKey: 'groupId' });

Subject.hasMany(Task, { foreignKey: 'subjectId' });
Task.belongsTo(Subject, { foreignKey: 'subjectId' });

User.hasMany(Task, { foreignKey: 'authorId' });
Task.belongsTo(User, { foreignKey: 'authorId' });

Group.hasMany(Schedule, { foreignKey: 'groupId' });
Schedule.belongsTo(Group, { foreignKey: 'groupId' });

Subject.hasMany(Schedule, { foreignKey: 'subjectId' });
Schedule.belongsTo(Subject, { foreignKey: 'subjectId' });

module.exports = {
    sequelize,
    User,
    Group,
    Subject,
    Task,
    Schedule
};