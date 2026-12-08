'use strict';
const router=require('express').Router();
const rateLimit=require('../rate-limit');
const service=require('../assessment-service');
const {sameOrigin}=require('../report-access');
router.use((req,res,next)=>{res.set('Cache-Control','no-store');next();});
const adminRequired=(req,res)=>res.status(403).json({success:false,code:'AI_ADMIN_REQUIRED',error:'Only administrators can request assessments.'});
// Compatibility with older clients: loading saved results never calls the model.
router.post('/start',sameOrigin,rateLimit('public-assessment', {windowMs:60000,max:20,standardHeaders:true,legacyHeaders:false}), (req,res)=>{
 if(!req.is('application/json'))return res.status(415).json({success:false,error:'Send an application/json request.'});
 if(req.body?.retry===true)return adminRequired(req,res);
 service.startAll();
 res.status(202).json({success:true,data:service.status()});
});
router.get('/status',(req,res)=>res.json({success:true,data:service.status()}));
router.post('/:id/try',adminRequired);
module.exports=router;
