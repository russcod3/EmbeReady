'use strict';
const router=require('express').Router();
const rateLimit=require('express-rate-limit');
const service=require('../assessment-service');
const {ownerHash,sameOrigin}=require('../report-access');
router.use((req,res,next)=>{res.set('Cache-Control','no-store');next();});
router.post('/start',sameOrigin,rateLimit({windowMs:60000,max:20,standardHeaders:true,legacyHeaders:false}), (req,res)=>{
 if(!req.is('application/json'))return res.status(415).json({success:false,error:'Send an application/json request.'});
 const owner=ownerHash(req);
 if(req.body?.retry===true){
  if(!owner)return res.status(403).json({success:false,error:'Only reports submitted from this browser can be retried.'});
  service.retryFailed({ownerHash:owner});
 }else service.startAll();
 // Loading installs saved mock/legacy results; retry applies only to failed community reports.
 res.status(202).json({success:true,data:service.status(owner)});
});
router.get('/status',(req,res)=>res.json({success:true,data:service.status(ownerHash(req))}));
module.exports=router;
