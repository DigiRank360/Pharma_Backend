
const express = require('express');
const router = express.Router();
const { getCategories, getCategoryById, createCategory, updateCategory, deleteCategory } = require('../controllers/categoryController');
const { protect, admin } = require('../middleware/authMiddleware');

router.use((req,res,next)=>{
    if(req.method!=='GET'||req.query.scope!=='admin')return next();
    return protect(req,res,()=>admin(req,res,()=>{req.manage=true;next()}));
});
router.route('/')
    .get(getCategories)
    .post(protect, admin, createCategory);
router.route('/:id')
    .get(getCategoryById)
    .put(protect, admin, updateCategory)
    .delete(protect, admin, deleteCategory);

module.exports = router;
