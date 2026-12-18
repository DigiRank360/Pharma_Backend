//path: Pharma_Backend/resetAdmin.js
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('./models/User');

const resetAdmin = async () => {
    try {
        await mongoose.connect('mongodb+srv://laptopwalecustomers_db_user:vbqA5ETMvx6OkzVv@cluster0.hbhkntz.mongodb.net/laptopwale');

        console.log('Connected to DB');

        // Delete all existing admins
        const deleteResult = await User.deleteMany({ isAdmin: true });
        console.log('Deleted existing admins. Count:', deleteResult.deletedCount);

        // Create new admin
        const newAdmin = new User({
            name: 'Super Admin',
            email: 'admin@laptopwale.com',
            password: 'AdminPassword123!',
            phone: '0000000000',
            isAdmin: true
        });

        await newAdmin.save();
        console.log('✅ New admin created successfully.');
        console.log('Email: admin@laptopwale.com');
        console.log('Password: AdminPassword123!');

        process.exit(0);
    } catch (error) {
        console.error('Error resetting admin:', error);
        process.exit(1);
    }
};

resetAdmin();
