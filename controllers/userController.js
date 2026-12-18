const User = require('../models/User');
const generateToken = require('../utils/generateToken');

// @desc    Auth user & get token
// @route   POST /api/users/login
// @access  Public
const authUser = async (req, res) => {
    try {
        const { email, password } = req.body;

        if (typeof email !== 'string' || typeof password !== 'string')
            return res.status(400).json({ message: 'Invalid credentials' });
        const user = await User.findOne({ email });

        if (user && (await user.matchPassword(password))) {
            if(req.get('X-Admin-Session')==='1'&&!user.isAdmin)return res.status(403).json({message:'Administrator access required'});
            const token = generateToken(user._id);

            // Set HTTP-only cookie
            res.cookie(req.get('X-Admin-Session')==='1'?'rapAdmin':'jwt', token, {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'strict',
                maxAge: 30 * 24 * 60 * 60 * 1000,
            });

            res.json({
                _id: user._id,
                name: user.name,
                email: user.email,
                isAdmin: user.isAdmin,
                token: token,
            });
        } else {
            res.status(401).json({ message: 'Invalid email or password' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Register a new user
// @route   POST /api/users
// @access  Public
const registerUser = async (req, res) => {
    try {
        const { name, email, password } = req.body;

        if (
            typeof name !== 'string' ||
            !name.trim() ||
            typeof email !== 'string' ||
            !/^\S+@\S+\.\S+$/.test(email) ||
            typeof password !== 'string' ||
            password.length < 8
        )
            return res.status(400).json({ message: 'Invalid registration' });
        const userExists = await User.findOne({ email });

        if (userExists) {
            res.status(400).json({ message: 'User already exists' });
            return;
        }

        const user = await User.create({
            name,
            email,
            password,
            isAdmin: false,
        });

        if (user) {
            res.status(201).json({
                _id: user._id,
                name: user.name,
                email: user.email,
                isAdmin: user.isAdmin,
                token: generateToken(user._id),
            });
        } else {
            res.status(400).json({ message: 'Invalid user data' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get user profile
// @route   GET /api/users/profile
// @access  Private
const getUserProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);

        if (user) {
            res.json({
                _id: user._id,
                name: user.name,
                email: user.email,
                isAdmin: user.isAdmin,
                phone: user.phone,
                addresses: user.addresses, // Include addresses
            });
        } else {
            res.status(404).json({ message: 'User not found' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update user profile
// @route   PUT /api/users/profile
// @access  Private
const updateUserProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);

        if (user) {
            if (
                (req.body.email !== undefined &&
                    (typeof req.body.email !== 'string' || !/^\S+@\S+\.\S+$/.test(req.body.email))) ||
                (req.body.phone &&
                    (typeof req.body.phone !== 'string' || !/^\+?[0-9 ]{7,18}$/.test(req.body.phone))) ||
                (req.body.name !== undefined && (typeof req.body.name !== 'string' || !req.body.name.trim()))
            )
                return res.status(400).json({ message: 'Invalid profile' });
            user.name = req.body.name || user.name;
            user.email = req.body.email || user.email;
            user.phone = req.body.phone || user.phone;

            if (req.body.password && (typeof req.body.password !== 'string' || req.body.password.length < 8))
                return res.status(400).json({ message: 'Password too short' });
            if (req.body.password) {
                user.password = req.body.password;
            }

            const updatedUser = await user.save();

            res.json({
                _id: updatedUser._id,
                name: updatedUser.name,
                email: updatedUser.email,
                isAdmin: updatedUser.isAdmin,
                token: generateToken(updatedUser._id),
            });
        } else {
            res.status(404).json({ message: 'User not found' });
        }
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Add new address
// @route   POST /api/users/address
// @access  Private
const addUserAddress = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        const { name, phone, type, street, city, state, pincode, country, isDefault } = req.body;
        if (
            [name, phone, street, city, state, pincode, country].some(
                (v) => v !== undefined && (typeof v !== 'string' || !v.trim() || v.length > 150),
            ) ||
            (type && !['Home', 'Work', 'Other'].includes(type)) ||
            (phone && !/^\+?[0-9 ]{7,18}$/.test(phone))
        )
            return res.status(400).json({ message: 'Invalid address' });

        // If this is set as default, unset others
        if (isDefault) {
            user.addresses.forEach((addr) => {
                addr.isDefault = false;
            });
        }

        // If first address, make it default
        const makeDefault = user.addresses.length === 0 ? true : isDefault || false;

        user.addresses.push({
            name,
            phone,
            type: type || 'Home',
            street,
            city,
            state,
            pincode,
            country: country || 'India',
            isDefault: makeDefault,
        });

        await user.save();
        res.status(201).json(user.addresses);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Get all user addresses
// @route   GET /api/users/addresses
// @access  Private
const getUserAddresses = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        res.json(user.addresses);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Update address
// @route   PUT /api/users/address/:addressId
// @access  Private
const updateUserAddress = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        const address = user.addresses.id(req.params.addressId);

        if (!address) {
            return res.status(404).json({ message: 'Address not found' });
        }

        const { name, phone, type, street, city, state, pincode, country, isDefault } = req.body;
        if (
            [name, phone, street, city, state, pincode, country].some(
                (v) => v !== undefined && (typeof v !== 'string' || !v.trim() || v.length > 150),
            ) ||
            (type && !['Home', 'Work', 'Other'].includes(type)) ||
            (phone && !/^\+?[0-9 ]{7,18}$/.test(phone))
        )
            return res.status(400).json({ message: 'Invalid address' });

        // If setting as default, unset others
        if (isDefault) {
            user.addresses.forEach((addr) => {
                addr.isDefault = false;
            });
        }

        if (name) address.name = name;
        if (phone) address.phone = phone;
        if (type) address.type = type;
        if (street) address.street = street;
        if (city) address.city = city;
        if (state) address.state = state;
        if (pincode) address.pincode = pincode;
        if (country) address.country = country;
        if (isDefault !== undefined) address.isDefault = isDefault;

        await user.save();
        res.json(user.addresses);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// @desc    Delete address
// @route   DELETE /api/users/address/:addressId
// @access  Private
const deleteUserAddress = async (req, res) => {
    try {
        const user = await User.findById(req.user._id);

        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }

        const address = user.addresses.id(req.params.addressId);

        if (!address) {
            return res.status(404).json({ message: 'Address not found' });
        }

        user.addresses.pull(req.params.addressId);
        await user.save();
        res.json(user.addresses);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

// No delivery or reset provider is configured. Fail closed.
const sendOTP = (_req, res) => res.status(503).json({ message: 'Phone authentication unavailable' });
const verifyOTP = sendOTP;
const forgotPassword = sendOTP;

// @desc    Logout user / clear cookie
// @route   POST /api/users/logout
// @access  Public
const logoutUser = (req, res) => {
    res.cookie(req.get('X-Admin-Session')==='1'?'rapAdmin':'jwt', '', {
        httpOnly: true,
        expires: new Date(0),
    });
    res.status(200).json({ message: 'Logged out successfully' });
};

module.exports = {
    authUser,
    registerUser,
    getUserProfile,
    updateUserProfile,
    addUserAddress,
    getUserAddresses,
    updateUserAddress,
    deleteUserAddress,
    sendOTP,
    verifyOTP,
    forgotPassword,
    logoutUser,
};
