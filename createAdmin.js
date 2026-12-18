require('dotenv').config();

const mongoose = require('mongoose');
const User = require('./models/User');

const createAdmin = async () => {
    try {
        const {
            MONGO_URI,
            ADMIN_NAME,
            ADMIN_EMAIL,
            ADMIN_PASSWORD,
            ADMIN_PHONE
        } = process.env;

        if (
            !MONGO_URI ||
            !ADMIN_EMAIL ||
            !ADMIN_PASSWORD ||
            !ADMIN_PHONE
        ) {
            throw new Error('Required environment variables missing.');
        }

        if (ADMIN_PASSWORD.length < 12) {
            throw new Error('Admin password must be at least 12 characters.');
        }

        await mongoose.connect(MONGO_URI);

        console.log('MongoDB connected');
        console.log('Database:', mongoose.connection.name);

        const email = ADMIN_EMAIL.trim().toLowerCase();

        const existingUser = await User.findOne({ email });

        if (existingUser) {
            console.log(
                existingUser.isAdmin
                    ? 'Admin already exists.'
                    : 'Email belongs to an existing customer.'
            );
            return;
        }

        const admin = await User.create({
            name: ADMIN_NAME || 'Super Admin',
            email,
            password: ADMIN_PASSWORD,
            phone: ADMIN_PHONE,
            isAdmin: true
        });

        console.log('Admin created successfully');
        console.log('Admin ID:', admin._id.toString());
        console.log('Email:', admin.email);
        console.log('Is Admin:', admin.isAdmin);

    } catch (error) {
        console.error('Admin creation failed:', error.name);
        process.exitCode = 1;
    } finally {
        await mongoose.disconnect();
    }
};

createAdmin();