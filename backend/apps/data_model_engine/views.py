from django.db import transaction, IntegrityError, DatabaseError
from django.db.models import Prefetch
from django.shortcuts import get_object_or_404
from django.views.decorators.cache import never_cache
from django.utils.decorators import method_decorator
from rest_framework.views import APIView
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError
from apps.organizations.models import Organization
from .models import DataModel, DataModelVersion, SchemaChange
from .permissions import member_for
from .services.validation import validate, fail, uuid_value
from .database.schema import plan, execute
from .database.naming import ensure_organization_schema
from .services.records import records

def payload(m):
    return {**m.schema,'id':str(m.pk),'archived':m.archived,'updatedAt':m.updated_at.isoformat(),'version':m.version,'versions':[{'version':v.version,'publishedAt':v.created_at.isoformat(),'schema':v.schema} for v in (m.prefetched_versions if hasattr(m, 'prefetched_versions') else m.versions.order_by('-version'))]}

@method_decorator(never_cache,name='dispatch')
class EngineView(APIView):
    permission_classes=[IsAuthenticated]
    def handle_exception(self, exc):
        if isinstance(exc,IntegrityError): exc=ValidationError('Database constraint violation.')
        elif isinstance(exc,DatabaseError): exc=ValidationError('Database operation failed; no changes committed.')
        return super().handle_exception(exc)
    def scope(self,request,action,write=False):
        member=member_for(request,action,lock=write)
        if write: Organization.objects.select_for_update().get(pk=member.organization_id)
        qs=DataModel.objects.filter(organization_id=member.organization_id,is_del=False)
        return member,qs.select_for_update() if write else qs
    def schema(self,request):
        return validate(request.data.get('schema',request.data) if isinstance(request.data,dict) else request.data)

class ModelsView(EngineView):
    def get(self,request):
        _,qs=self.scope(request,'view')
        qs=qs.order_by('-updated_at').prefetch_related(Prefetch('versions', queryset=DataModelVersion.objects.order_by('-version'), to_attr='prefetched_versions'))
        return Response([payload(m) for m in qs])
    @transaction.atomic
    def post(self,request):
        member,qs=self.scope(request,'create',True); s=self.schema(request)
        ensure_organization_schema(member.organization_id)
        m=DataModel.objects.create(organization_id=member.organization_id,created_by=request.user,key=s['key'],schema=s)
        return Response(payload(m),status=201)

class ValidateView(EngineView):
    def post(self,request):
        self.scope(request,'view'); self.schema(request); return Response({'valid':True})

class DetailView(EngineView):
    @transaction.atomic
    def delete(self,request,model_id):
        _,qs=self.scope(request,'delete',True)
        m=get_object_or_404(qs,pk=model_id)
        if m.version or m.versions.exists():
            fail('Published models must be archived, not deleted.')
        for other in qs.exclude(pk=m.pk):
            if any(r.get('targetModelId')==str(m.pk) for r in other.schema.get('relationships',[])):
                fail('Remove references from other models before deleting this draft.')
        m.delete()
        return Response(status=204)

    def get(self,request,model_id):
        _,qs=self.scope(request,'view'); return Response(payload(get_object_or_404(qs,pk=model_id)))
    @transaction.atomic
    def patch(self,request,model_id):
        _,qs=self.scope(request,'edit',True); m=get_object_or_404(qs,pk=model_id)
        if m.archived: fail('Restore model first.')
        m.schema=self.schema(request); m.key=m.schema['key']
        if m.version: plan(m)
        m.save(); return Response(payload(m))

class ActionView(EngineView):
    action=''
    @transaction.atomic
    def post(self,request,model_id):
        permission={'archive':'archive','restore':'restore','publish':'publish','migration-preview':'publish'}[self.action]
        _,qs=self.scope(request,permission,True); m=get_object_or_404(qs,pk=model_id)
        if self.action=='restore': m.archived=False; m.save(); return Response(payload(m))
        if self.action=='archive':
            for other in qs.filter(version__gt=0).exclude(pk=m.pk):
                if any(r['targetModelId']==str(m.pk) for r in other.published_schema['relationships']): fail('Model is referenced by another published model.')
            m.archived=True; m.save(); return Response(payload(m))
        if m.archived: fail('Restore model first.')
        m.schema=validate(m.schema); ops=plan(m)
        if self.action=='migration-preview': return Response({'operations':ops,'fromVersion':m.version})
        if m.published_schema==m.schema: return Response(payload(m))
        execute(ops); m.version+=1; m.published_schema=m.schema; m.save()
        DataModelVersion.objects.create(model=m,version=m.version,schema=m.schema,published_by=request.user)
        SchemaChange.objects.create(model=m,version=m.version,operations=ops)
        return Response(payload(m))

class VersionsView(EngineView):
    def get(self,request,model_id,version=None):
        _,qs=self.scope(request,'view'); m=get_object_or_404(qs,pk=model_id); result=payload(m)['versions']
        if version is not None:
            get_object_or_404(m.versions,version=version); return Response(next(v for v in result if v['version']==version))
        return Response(result)

class RecordsView(EngineView):
    @transaction.atomic
    def run(self,request,model_id,record_id=None):
        action={'GET':'view_records','POST':'create_records','PATCH':'edit_records','DELETE':'delete_records'}[request.method]
        context,qs=self.scope(request,action,True); m=get_object_or_404(qs,pk=model_id)
        try: limit=int(request.query_params.get('limit',50)); offset=int(request.query_params.get('offset',0))
        except ValueError: fail('Invalid pagination.')
        if not 1<=limit<=200 or not 0<=offset<=1000000: fail('Invalid pagination.')
        if request.method in ('PATCH','DELETE') and record_id is None: fail('Record ID required.')
        if request.method=='POST' and record_id is not None: fail('Use record collection.')
        result=records(m,request.method,request.data,record_id,limit,offset,runtime_context=context,actor=request.user,runtime_request=request)
        return Response(result,status=204 if request.method=='DELETE' else 201 if request.method=='POST' else 200)
    get=post=patch=delete=run
